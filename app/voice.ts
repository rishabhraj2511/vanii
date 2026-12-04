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
let source: AudioBufferSourceNode | undefined;
let generation = 0;
let queue: Promise<void> = Promise.resolve();
let stopCurrent: (() => void) | undefined;
export function meetingAudio() { return context; }
export function unlockAudio() {
  const Audio = window.AudioContext || (window as typeof window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if ((!context || context.state === "closed") && Audio) context = new Audio();
  if (context && context.state !== "running") void context.resume().catch(() => {});
  if (context) {
    const primer = context.createBufferSource();
    primer.buffer = context.createBuffer(1, 1, context.sampleRate);
    primer.connect(context.destination);
    primer.onended = () => primer.disconnect();
    primer.start();
  }
  window.speechSynthesis?.getVoices();
}
export function cancelSpeech() {
  generation++;
  stopCurrent?.();
  stopCurrent = undefined;
  window.speechSynthesis?.cancel();
  if (source) {
    try {
      source.stop();
    } catch {}
  }
  queue = Promise.resolve();
}
async function play(text: string, lang: string, speed: string, ticket: number) {
  if (ticket !== generation) return;
  const synth = window.speechSynthesis;
  const voice = synth
    ?.getVoices()
    .find((v) => v.lang.toLowerCase().split(/[-_]/)[0] === lang);
  if (voice && !window.matchMedia("(pointer: coarse)").matches) {
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.voice = voice;
    utterance.lang = voice.lang;
    utterance.rate = Number(speed);
    const played = await new Promise<boolean>((resolve) => {
      let timeout = setTimeout(() => {
        finish(false);
        synth.cancel();
      }, 2400);
      const finish = (ok: boolean) => {
        clearTimeout(timeout);
        resolve(ok);
      };
      stopCurrent = () => finish(true);
      utterance.onstart = () => {
        clearTimeout(timeout);
        timeout = setTimeout(() => { finish(false); synth.cancel(); }, Math.max(6000, text.length * 180));
      };
      utterance.onend = () => finish(true);
      utterance.onerror = () => finish(false);
      synth.speak(utterance);
    });
    if (ticket !== generation) return;
    stopCurrent = undefined;
    if (played) return;
  }
  if (!context || context.state !== "running")
    throw Error("Select Test voice to enable audio playback in this tab.");
  const { samples, sampleRate } = await renderVoice(
    text,
    lang === "zh" ? "cmn" : lang,
  );
  if (ticket !== generation) return;
  if (!samples.length) throw Error("This voice returned no audio.");
  const buffer = context.createBuffer(1, samples.length, sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < samples.length; i++) channel[i] = samples[i] / 32768;
  const track = context.createBufferSource();
  source = track;
  track.buffer = buffer;
  track.playbackRate.value = Number(speed);
  track.connect(context.destination);
  await new Promise<void>((resolve) => {
    track.onended = () => {
      track.disconnect();
      if (source === track) source = undefined;
      resolve();
    };
    track.start();
  });
}
export function speak(text: string, lang: string, speed: string) {
  const ticket = generation;
  const pending = queue.then(() => play(text, lang, speed, ticket));
  queue = pending.catch(() => {});
  return pending;
}
