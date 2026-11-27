type Peer = {
  pc: RTCPeerConnection;
  stream: MediaStream;
  pending: RTCIceCandidateInit[];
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
    private display: (id: string, stream: MediaStream | null) => void,
    private report: (message: string) => void,
  ) {}

  async peer(id: string, offer: boolean) {
    const existing = this.peers.get(id);
    if (existing) return existing;
    const pc = new RTCPeerConnection({
      iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
    });
    const stream = new MediaStream();
    const entry: Peer = { pc, stream, pending: [] };
    this.peers.set(id, entry);
    pc.onicecandidate = (event) => {
      if (event.candidate && !this.closed) {
        this.send(id, { candidate: event.candidate.toJSON() }).catch(() =>
          this.report("Media connection interrupted."),
        );
      }
    };
    pc.ontrack = (event) => {
      if (!stream.getTrackById(event.track.id)) stream.addTrack(event.track);
      this.display(id, stream);
    };
    pc.onconnectionstatechange = () => {
      if (pc.connectionState === "failed")
        this.report(
          "Media connection failed. Rejoin or try another network. Text chat is available.",
        );
    };
    if (offer) {
      for (const kind of ["audio", "video"])
        pc.addTransceiver(kind, { direction: "sendrecv" });
      await this.attachTracks(pc);
      await pc.setLocalDescription(await pc.createOffer());
      await this.send(id, { sdp: pc.localDescription });
    }
    return entry;
  }

  async signal(
    id: string,
    data: { sdp?: RTCSessionDescriptionInit; candidate?: RTCIceCandidateInit },
  ) {
    const { pc, pending } = await this.peer(id, false);
    if (data.sdp) {
      await pc.setRemoteDescription(data.sdp);
      for (const candidate of pending.splice(0))
        await pc.addIceCandidate(candidate);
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
    await Promise.all(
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
              type === "audio" ? { audio: true } : { video: true },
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
