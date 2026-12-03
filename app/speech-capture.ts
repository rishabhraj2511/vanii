import { LanguageWorker } from "./local-translator";
import { meetingAudio } from "./voice";

export function captureSpeech(
  track: MediaStreamTrack, lang: string, transcript: (text: string) => void,
  status: (message: string) => void, relay: (frame: Float32Array) => void,
) {
  const local = new LanguageWorker();
  let stopped = false, fallback = false, ready = false, processing = false;
  let node: AudioWorkletNode | undefined;
  let input: MediaStreamAudioSourceNode | undefined;
  let recognizer: any, restart: ReturnType<typeof setTimeout> | undefined;
  let frames: Float32Array[] = [], quiet = 0;
  const waiting: Float32Array[] = [];
  let lastSpeech = 0;
  const recent: Float32Array[] = [];

  async function transcribe() {
    if (processing || !ready || stopped) return;
    processing = true;
    try {
      while (waiting.length && !stopped) {
        const samples = waiting.shift()!;
        const line = await local.run({ type: "transcribe", samples, lang }, [samples.buffer]);
        if (!stopped && line.trim()) transcript(line.trim());
      }
    } catch { if (!stopped) status("Speech recognition is unavailable. Mute and restart the mic to retry."); }
    finally { processing = false; }
  }
  function sample(frame: Float32Array) {
    if (stopped || track.readyState !== "live") return;
    relay(frame);
    let energy = 0;
    for (const v of frame) energy += v * v;
    const speech = energy / frame.length > 0.00005;
    if (!fallback) {
      if (!lastSpeech && speech) lastSpeech = performance.now();
      if (lastSpeech) {
        recent.push(frame);
        if (recent.length > 45) recent.shift();
        if (performance.now() - lastSpeech > 8500) {
          frames = recent.splice(0, recent.length - 1);
          void useLocal();
        } else return;
      } else return;
    }
    if (!frames.length && !speech) return;
    frames.push(frame);
    quiet = speech ? 0 : quiet + 1;
    if (quiet < 3 && frames.length < 45) return;
    const voiced = frames.length - quiet;
    if (voiced >= 2) {
      const clip = new Float32Array(frames.length * frame.length);
      frames.forEach((part, i) => clip.set(part, i * frame.length));
      if (waiting.length >= 4) waiting.shift();
      waiting.push(clip);
      void transcribe();
    }
    frames = []; quiet = 0;
  }
  const context = meetingAudio();
  const capturing = (async () => {
    if (!context) throw Error("Audio unavailable.");
    await context.audioWorklet.addModule("./mic-processor.js");
    if (stopped) return;
    input = context.createMediaStreamSource(new MediaStream([track]));
    node = new AudioWorkletNode(context, "vanii-mic", { numberOfOutputs: 0 });
    node.port.onmessage = event => sample(event.data);
    input.connect(node);
  })();
  void capturing.catch(() => { if (!stopped) status("This browser could not start on-device microphone processing."); });

  async function useLocal() {
    if (stopped || fallback) return;
    fallback = true;
    stopNative();
    status("Preparing on-device speech recognition…");
    try {
      await capturing;
      if (stopped) return;
      await local.run({ type: "prepare" });
      if (!stopped) { ready = true; status("Automatic captions on"); void transcribe(); }
    } catch { if (!stopped) status("Speech recognition could not load. Check your connection, then restart the mic."); }
  }
  function stopNative() {
    clearTimeout(restart);
    if (recognizer) {
      recognizer.onend = recognizer.onerror = recognizer.onresult = recognizer.onstart = null;
      try { recognizer.abort(); } catch {}
      recognizer = undefined;
    }
  }
  const Speech = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
  if (Speech) {
    try {
      recognizer = new Speech();
      recognizer.lang = ({ en: "en-IN", hi: "hi-IN", zh: "zh-CN" } as Record<string,string>)[lang] || lang;
      recognizer.continuous = true;
      recognizer.interimResults = false;
      recognizer.onstart = () => status("Automatic captions on");
      recognizer.onresult = (e: any) => {
        lastSpeech = 0; recent.length = 0;
        for (let i = e.resultIndex; i < e.results.length; i++) {
          const line = e.results[i][0].transcript.trim();
          if (!stopped && e.results[i].isFinal && line) transcript(line);
        }
      };
      recognizer.onerror = (e: { error: string }) => {
        if (e.error !== "no-speech") void useLocal();
      };
      recognizer.onend = () => {
        if (!stopped && !fallback) restart = setTimeout(() => {
          try { recognizer.start(track); } catch { void useLocal(); }
        }, 250);
      };
      recognizer.start(track);
    } catch { void useLocal(); }
  } else void useLocal();
  return () => {
    stopped = true;
    stopNative(); local.close();
    input?.disconnect(); node?.port.close(); node?.disconnect();
    waiting.length = frames.length = 0;
  };
}
