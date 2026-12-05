import { createPlayer, playThroughSpeaker, releasePlayer, retrySpeakerStreams } from "./speaker";

let worker: Worker | undefined;
type AudioResult = { samples: Int16Array; sampleRate: number };
function renderVoice(text: string, language: string): Promise<AudioResult> {
  worker ||= new Worker("./voice-worker.js", { type: "module" });
  const current = worker,
    { port1, port2 } = new MessageChannel();
  return new Promise((resolve, reject) => {
    const done = () => {
      clearTimeout(timer);
      current.removeEventListener("error", failed);
      port1.close();
    };
    const failed = () => {
      done();
      current.terminate();
      if (worker === current) worker = undefined;
      reject(Error("Vanii could not load this voice. Please try again."));
    };
    const timer = setTimeout(failed, 25000);
    current.addEventListener("error", failed, { once: true });
    port1.onmessage = ({ data }) => {
      done();
      if (data.error) reject(Error(data.error));
      else resolve(data);
    };
    current.postMessage({ text, language }, [port2]);
  });
}
let context: AudioContext | undefined;
let player: HTMLAudioElement | undefined;
let primerUrl: string | undefined;
let generation = 0;
let queue: Promise<void> = Promise.resolve();
let stopCurrent: (() => void) | undefined;
export function meetingAudio() { return context; }

function waveUrl(samples: Int16Array, rate: number) {
  const header = new ArrayBuffer(44), view = new DataView(header);
  const tag = (offset: number, name: string) => {
    for (let i = 0; i < name.length; i++) view.setUint8(offset + i, name.charCodeAt(i));
  };
  tag(0, "RIFF"); view.setUint32(4, 36 + samples.byteLength, true);
  tag(8, "WAVE"); tag(12, "fmt "); view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); view.setUint16(22, 1, true);
  view.setUint32(24, rate, true); view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true); view.setUint16(34, 16, true);
  tag(36, "data"); view.setUint32(40, samples.byteLength, true);
  return URL.createObjectURL(new Blob([header, new Int16Array(samples)], { type: "audio/wav" }));
}

export function unlockAudio() {
  const Audio = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if ((!context || context.state === "closed") && Audio) context = new Audio();
  if (context && context.state !== "running") void context.resume().catch(() => {});
  // Reuse this element after the join gesture. Mobile browsers grant playback per element.
  player ||= createPlayer();
  if (!stopCurrent && (player.paused || player.ended)) {
    primerUrl ||= waveUrl(new Int16Array(800), 16000);
    player.src = primerUrl;
    void playThroughSpeaker(player).catch(() => {});
  }
  retrySpeakerStreams();
}

export function cancelSpeech() {
  generation++;
  stopCurrent?.();
  queue = Promise.resolve();
}

export function closeVoice() {
  cancelSpeech();
  if (player) releasePlayer(player);
  player = undefined;
  if (primerUrl) URL.revokeObjectURL(primerUrl);
  primerUrl = undefined;
  worker?.terminate(); worker = undefined;
}

async function play(text: string, lang: string, speed: string, ticket: number, started?: () => void) {
  if (ticket !== generation) return;
  const { samples, sampleRate } = await renderVoice(text, lang === "zh" ? "cmn" : lang);
  if (ticket !== generation) return;
  if (!samples.some(sample => Math.abs(sample) > 8)) throw Error("This voice produced silent audio.");
  const audio = player ||= createPlayer();
  const url = waveUrl(samples, sampleRate);
  audio.src = url;
  audio.playbackRate = Number(speed) || 1;
  return new Promise<void>((resolve, reject) => {
    let finished = false;
    const finish = (error?: Error) => {
      if (finished) return;
      finished = true;
      clearTimeout(timer);
      audio.onended = audio.onerror = audio.onplaying = null;
      audio.pause();
      URL.revokeObjectURL(url);
      stopCurrent = undefined;
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => finish(Error("Playback stalled. Check the speaker and replay the translation.")),
      10000 + samples.length / sampleRate / audio.playbackRate * 1000);
    stopCurrent = () => finish();
    audio.onplaying = () => started?.();
    audio.onerror = () => finish(Error("This speaker could not play the audio."));
    audio.onended = () => finish(audio.currentTime > 0 ? undefined : Error("Playback did not start."));
    void playThroughSpeaker(audio).catch(() => {
      if (stopCurrent && audio.src === url) finish(Error("Tap Replay translation or test your speaker to enable sound."));
    });
  });
}

export function speak(text: string, lang: string, speed: string, started?: () => void) {
  const ticket = generation;
  const pending = queue.then(() => play(text, lang, speed, ticket, started));
  queue = pending.catch(() => {});
  return pending;
}
