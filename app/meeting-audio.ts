import { meetingAudio, meetingOutput, speakerBlocked } from "./speaker";

type Profile = { language: string; relay: boolean; publicKey: string };
type AudioPeer = {
  language?: string; remoteKey?: string; key?: CryptoKey; sendRelay?: boolean;
  input?: MediaStreamAudioSourceNode; meter?: AnalyserNode; gain?: GainNode;
  wave?: Float32Array<ArrayBuffer>; track?: MediaStreamTrack; heardAt?: number; signature?: string; next: number;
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
    if (peer.remoteKey === value.publicKey) return;
    const remote = await crypto.subtle.importKey("raw", stringToBytes(value.publicKey),
      { name: "ECDH", namedCurve: "P-256" }, false, []);
    peer.key = await crypto.subtle.deriveKey({ name: "ECDH", public: remote },
      (await this.keyPair).privateKey, { name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    peer.remoteKey = value.publicKey;
  }
  direct(id: string, stream: MediaStream | null, hasSpeech: boolean) {
    const peer = this.peer(id);
    const track = stream?.getAudioTracks().find(t => t.readyState === "live");
    if (track !== peer.track) this.stopDirect(peer);
    peer.track = track;
    this.route(peer);
    if (!peer.meter || !peer.wave || !peer.gain) return;
    peer.meter.getFloatTimeDomainData(peer.wave);
    if (hasSpeech && !track?.muted && peer.wave.some(value => Math.abs(value) > 0.001))
      peer.heardAt = Date.now();
    // RTP statistics alone cannot tell whether this track reached the sound graph.
    peer.connected = !!(hasSpeech && !speakerBlocked() && Date.now() - (peer.heardAt || 0) < 8000);
    if (peer.connected) this.stopRelay(peer);
    peer.gain.gain.value = peer.scheduled.size ? 0 : 1;
  }
  private stopDirect(peer: AudioPeer) {
    peer.input?.disconnect(); peer.meter?.disconnect(); peer.gain?.disconnect();
    peer.input = peer.meter = peer.gain = undefined;
    peer.wave = undefined; peer.heardAt = 0; peer.connected = false;
  }
  private stopRelay(peer: AudioPeer) {
    for (const node of peer.scheduled) node.stop();
    peer.scheduled.clear();
    peer.next = 0;
  }
  private route(peer: AudioPeer) {
    const context = meetingAudio();
    if (!this.usesOriginal() || !peer.track || peer.track.readyState !== "live" || !context) {
      this.stopDirect(peer);
      if (!this.usesOriginal()) this.stopRelay(peer);
      return;
    }
    if (peer.input) return;
    peer.input = context.createMediaStreamSource(new MediaStream([peer.track]));
    peer.meter = context.createAnalyser();
    peer.meter.fftSize = 2048;
    peer.wave = new Float32Array(peer.meter.fftSize);
    peer.gain = context.createGain();
    peer.gain.gain.value = peer.scheduled.size ? 0 : 1;
    peer.input.connect(peer.meter).connect(peer.gain).connect(meetingOutput());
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
    source.connect(meetingOutput());
    if (peer.next > context.currentTime + 2) return source.disconnect();
    const start = Math.max(context.currentTime + 0.03, peer.next);
    peer.next = start + buffer.duration;
    peer.scheduled.add(source);
    if (peer.gain) peer.gain.gain.value = 0;
    source.onended = () => {
      source.disconnect();
      peer.scheduled.delete(source);
      if (!peer.scheduled.size && peer.gain) peer.gain.gain.value = 1;
    };
    source.start(start);
  }
  remove(id: string) {
    const peer = this.peers.get(id);
    if (peer) { this.stopDirect(peer); this.stopRelay(peer); }
    this.peers.delete(id);
  }
  retain(ids: Set<string>) { for (const id of this.peers.keys()) if (!ids.has(id)) this.remove(id); }
  close() {
    this.closed = true;
    this.retain(new Set());
    this.resetCapture();
  }
}
