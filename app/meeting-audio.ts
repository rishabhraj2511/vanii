import { meetingAudio } from "./voice";

type Profile = { language: string; relay: boolean; publicKey: string };
type AudioPeer = {
  language?: string; remoteKey?: string; key?: CryptoKey; sendRelay?: boolean;
  direct?: MediaStreamAudioSourceNode; track?: MediaStreamTrack; signature?: string; next: number;
  scheduled: Set<AudioBufferSourceNode>; connected: boolean;
};
const bytesToString = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));
const stringToBytes = (value: string) => Uint8Array.from(atob(value), c => c.charCodeAt(0));

// The live relay is only used by listeners who need original audio and cannot
// reach the speaker through WebRTC. Decryption keys never leave the browsers.
export class MeetingAudio {
  private peers = new Map<string, AudioPeer>();
  private keyPair = crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, false, ["deriveKey"]);
  private publicKey = this.keyPair.then(keys => crypto.subtle.exportKey("raw", keys.publicKey))
    .then(raw => bytesToString(new Uint8Array(raw)));
  private frames: Float32Array[] = [];
  private sending = false;
  private closed = false;

  constructor(
    private preferences: () => { speaker: string; listener: string },
    private post: (action: string, data: object) => Promise<unknown>,
    private report: (message: string) => void,
  ) {}
  private peer(id: string) {
    let peer = this.peers.get(id);
    if (!peer) {
      peer = { next: 0, connected: false, scheduled: new Set() };
      this.peers.set(id, peer);
    }
    return peer;
  }
  usesOriginal() { return this.preferences().listener === "original"; }
  async profile(id: string, value: Profile) {
    const peer = this.peer(id);
    peer.language = value.language;
    peer.sendRelay = value.relay;
    this.route(peer);
    if (peer.remoteKey === value.publicKey) return;
    const remote = await crypto.subtle.importKey("raw", stringToBytes(value.publicKey),
      { name: "ECDH", namedCurve: "P-256" }, false, []);
    peer.key = await crypto.subtle.deriveKey({ name: "ECDH", public: remote },
      (await this.keyPair).privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    peer.remoteKey = value.publicKey;
  }
  direct(id: string, stream: MediaStream | null, connected: boolean) {
    const peer = this.peer(id);
    const track = stream?.getAudioTracks()[0];
    const context = meetingAudio();
    const receiving = !!(connected && track && !track.muted && track.readyState === "live");
    if (peer.connected === receiving && peer.track === track) return;
    peer.direct?.disconnect(); peer.direct = undefined;
    peer.track = track;
    peer.connected = receiving;
    if (peer.connected && track && context)
      peer.direct = context.createMediaStreamSource(new MediaStream([track]));
    this.route(peer);
  }
  private route(peer: AudioPeer) {
    const original = this.usesOriginal();
    const context = meetingAudio();
    peer.direct?.disconnect();
    if (original && context) peer.direct?.connect(context.destination);
    if (!original || peer.connected) {
      for (const node of peer.scheduled) node.stop();
      peer.scheduled.clear(); peer.next = 0;
    }
  }
  refresh() {
    for (const peer of this.peers.values()) this.route(peer);
  }
  async announce(ids: string[]) {
    const publicKey = await this.publicKey;
    if (this.closed) return;
    await Promise.all(ids.map(async id => {
      const peer = this.peer(id);
      const voiceProfile = { language: this.preferences().speaker, publicKey,
        relay: this.usesOriginal() && !peer.connected };
      const signature = JSON.stringify(voiceProfile);
      if (signature === peer.signature) return;
      await this.post("signal", { target: id, data: { voiceProfile } });
      peer.signature = signature;
    }));
  }
  capture(frame: Float32Array) {
    if (!Array.from(this.peers.values()).some(p => p.sendRelay && p.key)) {
      this.frames = []; return;
    }
    this.frames.push(frame);
    if (this.frames.length < 4) return;
    const frames = this.frames;
    this.frames = [];
    if (this.sending) return; // Stay live across a slow upload.
    const samples = new Int8Array(frames.length * frame.length);
    frames.forEach((part, n) => {
      for (let i = 0; i < part.length; i++)
        samples[n * part.length + i] = Math.round(Math.max(-1, Math.min(1, part[i])) * 127);
    });
    this.sending = true;
    void Promise.all(Array.from(this.peers, async ([target, peer]) => {
      if (!peer.sendRelay || !peer.key) return;
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, peer.key, samples);
      if (!this.closed && this.peers.get(target) === peer && peer.sendRelay)
        await this.post("audio", { target, iv: bytesToString(iv), packet: bytesToString(new Uint8Array(cipher)) });
    })).catch(() => { if (!this.closed) this.report("The audio relay lost a packet. Check the meeting connection."); })
      .finally(() => { this.sending = false; });
  }
  resetCapture() { this.frames = []; }
  async receive(id: string, data: { iv: string; packet: string }) {
    const peer = this.peers.get(id), context = meetingAudio();
    if (!peer?.key || !context || peer.connected || !this.usesOriginal()) return;
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: stringToBytes(data.iv) },
      peer.key, stringToBytes(data.packet));
    if (this.closed || this.peers.get(id) !== peer || peer.connected || !this.usesOriginal() || context.state !== "running") return;
    const samples = new Int8Array(raw);
    const buffer = context.createBuffer(1, samples.length, 16000);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 127;
    const source = context.createBufferSource();
    source.buffer = buffer;
    source.connect(context.destination);
    if (peer.next > context.currentTime + 2) return source.disconnect();
    const start = Math.max(context.currentTime + 0.03, peer.next);
    peer.next = start + buffer.duration;
    peer.scheduled.add(source);
    source.onended = () => { source.disconnect(); peer.scheduled.delete(source); };
    source.start(start);
  }
  remove(id: string) {
    const peer = this.peers.get(id);
    peer?.direct?.disconnect();
    for (const node of peer?.scheduled || []) node.stop();
    this.peers.delete(id);
  }
  retain(ids: Set<string>) { for (const id of this.peers.keys()) if (!ids.has(id)) this.remove(id); }
  close() { this.closed = true; this.retain(new Set()); this.resetCapture(); }
}
