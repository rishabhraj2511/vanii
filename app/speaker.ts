// Voice, the microphone relay and remote WebRTC tracks enter the same output.
// Start that output in the button gesture, before any downloads or signaling.
type OutputContext = AudioContext & { setSinkId?: (id: string) => Promise<void> };
type AudioRoute = "system" | "media";

let context: OutputContext | undefined;
let bus: GainNode | undefined;
let bridge: MediaStreamAudioDestinationNode | undefined;
let player: HTMLAudioElement | undefined;
let route: AudioRoute = "system";
let sink = "";
let blocked = false;
let restored = false;

function notify() { window.dispatchEvent(new Event("vanii:speaker")); }
export function meetingAudio() { return context; }
export function selectedSpeaker() { return sink; }
export function speakerBlocked() {
  return blocked || context?.state !== "running" || (throughPlayer() && !!player?.paused);
}
function throughPlayer() { return route === "media" || (!!sink && !context?.setSinkId); }

function connectOutput() {
  if (!context || !bus) return;
  bus.disconnect();
  if (!throughPlayer()) {
    player?.pause();
    bus.connect(context.destination);
    return;
  }
  if (!bridge || !player) {
    bridge = context.createMediaStreamDestination();
    player = document.createElement("audio");
    player.setAttribute("playsinline", "");
    player.hidden = true;
    document.body.appendChild(player);
    player.srcObject = bridge.stream;
    player.onplaying = player.onpause = notify;
  }
  bus.connect(bridge);
}

function playOutput() {
  const active = context;
  if (!active) return;
  const resumed = active.state === "running" ? Promise.resolve() : active.resume();
  const audible = throughPlayer() && player ? player.play() : Promise.resolve();
  void Promise.all([resumed, audible]).then(() => {
    if (active === context) { blocked = false; notify(); }
  }, () => { if (active === context) { blocked = true; notify(); } });
}

export function unlockAudio() {
  if (!restored) {
    restored = true;
    try { if (sessionStorage.getItem("vanii.audio.route") === "media") route = "media"; } catch {}
  }
  if (!context || context.state === "closed") {
    const Audio = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Audio) return;
    context = new Audio({ latencyHint: "interactive" });
    context.onstatechange = notify;
    bus = context.createGain();
    connectOutput();
    navigator.mediaDevices?.addEventListener("devicechange", checkSelectedOutput);
  }
  playOutput();
}

export function meetingOutput() {
  if (!bus) throw Error("Tap Enable meeting audio to start the speaker.");
  return bus;
}

export async function selectSpeaker(id: string) {
  unlockAudio();
  const previous = sink;
  try {
    if (context?.setSinkId) await context.setSinkId(id);
    sink = id;
    connectOutput();
    if (throughPlayer() && player?.setSinkId) await player.setSinkId(id);
  } catch {
    sink = previous;
    if (context?.setSinkId) await context.setSinkId(previous).catch(() => {});
    connectOutput();
    throw Error("This output is unavailable. Select System default or another speaker.");
  } finally { playOutput(); }
  window.dispatchEvent(new Event("vanii:output-change"));
}

async function checkSelectedOutput() {
  if (!sink) return;
  const previous = sink;
  const devices = await navigator.mediaDevices.enumerateDevices().catch(() => null);
  if (devices && sink === previous && !devices.some(d => d.kind === "audiooutput" && d.deviceId === previous))
    await selectSpeaker("").catch(() => {});
}

export async function testSpeaker(switchRoute = false) {
  unlockAudio();
  if (!context) throw Error("Audio output is unavailable in this browser.");
  if (switchRoute) {
    route = throughPlayer() ? "system" : "media";
    if (route === "system" && sink && !context?.setSinkId) sink = "";
    connectOutput();
    if (throughPlayer() && player?.setSinkId && sink) await player.setSinkId(sink);
    playOutput();
    try { sessionStorage.setItem("vanii.audio.route", route); } catch {}
    window.dispatchEvent(new Event("vanii:output-change"));
  }
  const active = context;
  const buffer = active.createBuffer(1, Math.round(active.sampleRate * 0.95), active.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) {
    const t = i / active.sampleRate;
    const local = t < 0.45 ? t : t - 0.48;
    if (local <= 0 || local >= 0.37) continue;
    const fade = Math.min(1, local / 0.02, (0.37 - local) / 0.04);
    data[i] = 0.35 * fade * Math.sin(2 * Math.PI * (t < 0.45 ? 520 : 780) * local);
  }
  const source = active.createBufferSource();
  source.buffer = buffer;
  source.connect(meetingOutput());
  return new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      source.onended = null;
      source.stop(); source.disconnect();
      reject(Error("The speaker did not start. Try the other audio output."));
    }, 3500);
    source.onended = () => {
      clearTimeout(timer); source.disconnect();
      if (speakerBlocked()) reject(Error("Audio output is paused. Try the other audio output."));
      else resolve();
    };
    source.start();
  });
}

export function closeOutput() {
  navigator.mediaDevices?.removeEventListener("devicechange", checkSelectedOutput);
  bus?.disconnect(); bus = undefined;
  if (player) { player.onplaying = player.onpause = null; player.pause(); player.srcObject = null; player.remove(); }
  player = undefined;
  bridge?.stream.getTracks().forEach(track => track.stop()); bridge = undefined;
  if (context) { context.onstatechange = null; void context.close().catch(() => {}); }
  context = undefined; sink = ""; blocked = false;
}
