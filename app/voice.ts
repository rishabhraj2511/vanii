import { closeOutput, meetingAudio, meetingOutput, speakerBlocked } from "./speaker";
export { meetingAudio, unlockAudio } from "./speaker";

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
let generation = 0;
let queue: Promise<void> = Promise.resolve();
let stopCurrent: (() => void) | undefined;
export function cancelSpeech() {
  generation++;
  stopCurrent?.();
  queue = Promise.resolve();
}

export function closeVoice() {
  cancelSpeech();
  closeOutput();
  worker?.terminate(); worker = undefined;
}

async function play(text: string, lang: string, speed: string, ticket: number, started?: () => void) {
  if (ticket !== generation) return;
  const { samples, sampleRate } = await renderVoice(text, lang === "zh" ? "cmn" : lang);
  if (ticket !== generation) return;
  if (!samples.some(sample => Math.abs(sample) > 8)) throw Error("This voice produced silent audio.");
  const context = meetingAudio();
  if (!context || speakerBlocked()) throw Error("Tap Enable meeting audio, then replay the translation.");
  const buffer = context.createBuffer(1, samples.length, sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.playbackRate.value = Number(speed) || 1;
  source.connect(meetingOutput());
  return new Promise<void>((resolve, reject) => {
    const finish = (error?: Error) => {
      clearTimeout(timer);
      source.onended = null;
      source.stop(); source.disconnect();
      stopCurrent = undefined;
      if (error) reject(error); else resolve();
    };
    const timer = setTimeout(() => finish(Error("Playback paused. Enable meeting audio and replay the translation.")),
      3000 + buffer.duration * 1000 / source.playbackRate.value);
    stopCurrent = () => finish();
    source.onended = () => finish();
    source.start();
    started?.();
  });
}

export function speak(text: string, lang: string, speed: string, started?: () => void) {
  const ticket = generation;
  const pending = queue.then(() => play(text, lang, speed, ticket, started));
  queue = pending.catch(() => {});
  return pending;
}
