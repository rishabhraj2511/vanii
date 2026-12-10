import type { SpeechLine } from "./speech-capture";

type Peer = {
  pc: RTCPeerConnection;
  stream: MediaStream;
  captions?: RTCDataChannel;
  pending: RTCIceCandidateInit[];
  lastOffer: number;
  energy: number;
  receivedAt: number;
};
export class MeetingMedia {
  peers = new Map<string, Peer>();
  audio: MediaStreamTrack | null = null;
  camera: MediaStreamTrack | null = null;
  screen: MediaStreamTrack | null = null;
  closed = false;

  constructor(
    private id: string,
    private send: (target: string, data: unknown) => Promise<unknown>,
    private display: (id: string, stream: MediaStream | null, connected: boolean) => void,
    private caption: (id: string, line: SpeechLine) => void,
    private report: (message: string) => void,
  ) {}

  async peer(id: string, offer: boolean) {
    const existing = this.peers.get(id);
    if (existing) {
      if (offer && Date.now() - existing.lastOffer > 15000 &&
          ["failed", "disconnected", "new"].includes(existing.pc.connectionState))
        await this.offer(id, existing);
      return existing;
    }
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    const stream = new MediaStream();
    const entry: Peer = { pc, stream, pending: [], lastOffer: 0, energy: 0, receivedAt: 0 };
    this.peers.set(id, entry);
    const attachCaptions = (channel: RTCDataChannel) => {
      if (channel.label !== "captions") return;
      entry.captions = channel;
      channel.onmessage = event => {
        if (this.closed || this.peers.get(id) !== entry || typeof event.data !== "string" || event.data.length > 12000) return;
        try {
          const line = JSON.parse(event.data);
          if (typeof line.text === "string" && line.text.trim() && line.text.length <= 2000 &&
              typeof line.language === "string" && /^[a-z]{2,3}$/.test(line.language) &&
              typeof line.utterance === "string" && line.utterance.length <= 80 &&
              typeof line.partial === "boolean" && (line.revision === undefined ||
                (Number.isSafeInteger(line.revision) && line.revision >= 0 && line.revision <= 1e7)) &&
              (line.source === undefined || line.source === "sign")) this.caption(id, line);
        } catch { /* Ignore malformed captions. */ }
      };
    };
    pc.ondatachannel = event => attachCaptions(event.channel);
    pc.onicecandidate = (event) => {
      if (event.candidate && !this.closed) {
        this.send(id, { candidate: event.candidate.toJSON() }).catch(() =>
          this.report("Media connection interrupted."),
        );
      }
    };
    const display = () => {
      if (!this.closed && this.peers.get(id) === entry)
        this.display(id, stream, Date.now() - entry.receivedAt < 8000);
    };
    pc.ontrack = (event) => {
      if (!stream.getTrackById(event.track.id)) stream.addTrack(event.track);
      event.track.onunmute = event.track.onmute = event.track.onended = display;
      display();
    };
    pc.onconnectionstatechange = pc.oniceconnectionstatechange = display;
    if (offer) {
      attachCaptions(pc.createDataChannel("captions"));
      await this.offer(id, entry);
    }
    return entry;
  }

  broadcastCaption(line: SpeechLine) {
    const body = JSON.stringify(line);
    for (const { captions } of this.peers.values()) {
      if (captions?.readyState !== "open" || captions.bufferedAmount > 64000) continue;
      try { captions.send(body); } catch { /* Room polling also delivers this line. */ }
    }
  }

  async checkAudio(id: string) {
    const peer = this.peers.get(id);
    const receiver = peer?.pc.getReceivers().find(r => r.track?.kind === "audio");
    if (!peer || !receiver) return;
    try {
      const stats = await (receiver.getStats?.() ?? peer.pc.getStats(receiver.track));
      stats.forEach(row => {
        if (row.type !== "inbound-rtp" || (row.kind && row.kind !== "audio")) return;
        // Comfort-noise and muted RTP packets also advance the packet count.
        const energy = row.totalAudioEnergy;
        if (row.audioLevel > 0.001 || (Number.isFinite(energy) && energy > peer.energy + 1e-8))
          peer.receivedAt = Date.now();
        if (Number.isFinite(energy)) peer.energy = energy;
      });
    } catch { /* Keep the relay available when receiver statistics are unavailable. */ }
    if (!this.closed && this.peers.get(id) === peer)
      this.display(id, peer.stream, Date.now() - peer.receivedAt < 8000);
  }

  private async offer(id: string, peer: Peer) {
    peer.lastOffer = Date.now();
    const pc = peer.pc;
    if (pc.signalingState === "have-local-offer") {
      await pc.setLocalDescription({ type: "rollback" });
    }
    if (pc.signalingState !== "stable") return;
    const restart = pc.getTransceivers().length > 0;
    if (!restart) for (const kind of ["audio", "video"])
      pc.addTransceiver(kind, { direction: "sendrecv" });
    await this.attachTracks(pc);
    await pc.setLocalDescription(await pc.createOffer({ iceRestart: restart }));
    await this.send(id, { sdp: pc.localDescription });
  }

  async signal(
    id: string,
    data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
  ) {
    const { pc, pending } = await this.peer(id, false);
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      for (const candidate of pending.splice(0))
        await pc.addIceCandidate(candidate).catch(() => {});
      if (data.sdp.type === "offer") {
        // Answer with the transceivers negotiated by the remote offer.
        for (const transceiver of pc.getTransceivers())
          transceiver.direction = "sendrecv";
        await this.attachTracks(pc);
        await pc.setLocalDescription(await pc.createAnswer());
        await this.send(id, { sdp: pc.localDescription });
      }
    } else if (data.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate);
      else pending.push(data.candidate);
    }
  }

  private async attachTracks(pc: RTCPeerConnection) {
    await Promise.all(
      pc.getTransceivers().map((transceiver) => {
        const track =
          transceiver.receiver.track.kind === "audio"
            ? this.audio
            : this.screen || this.camera;
        return transceiver.sender.replaceTrack(track);
      }),
    );
  }
  private async sync() {
    await Promise.allSettled(
      Array.from(this.peers.values(), (peer) => this.attachTracks(peer.pc)),
    );
  }

  async toggle(type: "audio" | "camera" | "screen", ended: () => void) {
    if (this[type]) {
      this[type]!.stop();
      this[type] = null;
    } else {
      const devices = navigator.mediaDevices;
      const stream =
        type === "screen"
          ? await devices.getDisplayMedia({ video: true })
          : await devices.getUserMedia(
              type === "audio" ? { audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } } : { video: true },
            );
      const track = stream.getTracks()[0];
      if (this.closed) {
        track.stop();
        return;
      }
      this[type] = track;
      track.onended = () => {
        this[type] = null;
        void this.sync().finally(ended);
      };
    }
    await this.sync();
  }
  close() {
    this.closed = true;
    for (const peer of this.peers.values()) peer.pc.close();
    this.peers.clear();
    for (const track of [this.audio, this.camera, this.screen]) track?.stop();
  }
}
