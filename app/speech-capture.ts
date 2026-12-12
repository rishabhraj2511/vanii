import { LanguageWorker } from "./local-translator";
import { meetingAudio } from "./voice";

export type SpeechLine = { text: string; language: string; utterance: string; partial: boolean; revision?: number; source?: "sign" };
type Segment = { type: "partial" | "final"; samples: Float32Array; sequence: number };

// A microphone block can begin anywhere within the detector's pre-roll.
// Align quiet edges consistently for the bilingual model. Keep low-level
// consonants and leave continuous speech and the original audio untouched.
function alignSpeech(samples: Float32Array, partial: boolean) {
  const audible = (value: number) => Math.abs(value) > .003;
  const first = samples.findIndex(audible);
  if (first < 0) return samples;
  const start = Math.max(0, first - 1600);
  const last = partial ? samples.length : samples.findLastIndex(audible) + 1;
  const end = Math.min(samples.length, last + 800);
  const lead = Math.max(0, 1600 - first);
  const tail = partial ? 0 : Math.max(0, last + 800 - samples.length);
  if (!lead && !tail) return samples.subarray(start, end);
  const aligned = new Float32Array(lead + end - start + tail);
  aligned.set(samples.subarray(start, end), lead);
  return aligned;
}

export function captureSpeech(
  track: MediaStreamTrack, hint: string, transcript: (line: SpeechLine) => void,
  status: (message: string) => void, relay: (frame: Float32Array) => void,
) {
  const asr = new LanguageWorker();
  const bilingual = new LanguageWorker("./hindi-speech.js", "classic");
  let useBilingual = hint === "hi" || hint === "en";
  let detector: Worker | undefined;
  const captureId = crypto.randomUUID();
  const queue: Segment[] = [];
  const initialFrames: Float32Array[] = [];
  let stopped = false, detecting = false, ready = false, busy = false, failed = false;
  let input: MediaStreamAudioSourceNode | undefined;
  let node: AudioWorkletNode | undefined;
  let processor: ScriptProcessorNode | undefined;

  function unavailable() {
    if (stopped || failed) return;
    failed = true;
    detector?.terminate(); asr.close(); bilingual.close();
    queue.length = initialFrames.length = 0;
    status("Speech processing could not load. Check the connection and restart the mic.");
  }
  async function recognize(samples: Float32Array, partial: boolean) {
    // Shruti can read either language directly without a separate Whisper pass.
    if (useBilingual) {
      try {
        const line = await bilingual.result({ samples: alignSpeech(samples, partial) });
        // A short English phrase can carry a Hindi tag even when the model
        // emits English words. Route by the script of the actual transcript.
        const devanagari = /\p{Script=Devanagari}/u.test(line.text);
        if (!devanagari && /[a-z]/i.test(line.text)) return { ...line, lang: "en" };
        if (devanagari) {
          // Give short, ambiguous fragments more context before broadcasting.
          if (partial && samples.length < 16000 && (hint !== "hi" || line.text.includes(" "))) return;
          if (hint === "hi" || samples.length >= 22000) return { ...line, lang: "hi" };
        }
        if (partial) return;
      } catch {
        useBilingual = false;
      }
    }
    if (stopped || failed) return;
    const line = await asr.result({ type: "transcribe", samples, lang: hint });
    if (line.useHindi && !stopped && !failed) return bilingual.result({ samples });
    return line;
  }

  let interim: { sequence: number; text: string } | undefined;
  async function drain() {
    if (!ready || stopped || busy || failed) return;
    busy = true;
    try {
      while (queue.length && !stopped && !failed) {
        const segment = queue.shift()!;
        const revision = segment.samples.length;
        const partial = segment.type === "partial";
        const line = await recognize(segment.samples, partial);
        if (stopped || failed || !line?.lang || !line.text) continue;
        // If an early revision rewrites the first word, wait for more context
        // before replacing an already visible caption. Always send the final.
        if (partial && useBilingual) {
          if (revision < 24000 && interim?.sequence === segment.sequence &&
            !line.text.startsWith(interim.text.split(" ")[0])) continue;
          interim = { sequence: segment.sequence, text: line.text };
        } else interim = undefined;
        transcript({ text: line.text, language: line.lang, utterance: captureId + ":" + segment.sequence, partial, revision });
      }
    } catch { unavailable(); }
    finally { busy = false; }
  }
  function startRecognition() {
    const worker = new Worker("./speech-detector.js", { type: "module" });
    detector = worker;
    worker.onerror = unavailable;
    worker.onmessage = ({ data }) => {
      if (stopped || failed) return;
      if (data.type === "error") return unavailable();
      if (data.type === "ready") {
        detecting = true;
        if (useBilingual) worker.postMessage({ type: "shortClauses" });
        for (const frame of initialFrames.splice(0)) worker.postMessage(frame, [frame.buffer]);
        if (ready) status("Automatic captions on");
        return;
      }
      if (data.type === "start") return;
      // Keep only the newest interim for a phrase. Final lines always take precedence.
      const earlier = queue.findIndex(segment => segment.type === "partial" && segment.sequence === data.sequence);
      if (earlier >= 0) queue.splice(earlier, 1);
      if (data.type === "partial" && (!ready || queue.some(segment => segment.type === "final"))) return;
      if (queue.length >= 8) {
        queue.shift();
        status("Transcription is catching up. Some earlier speech may be missed.");
      }
      queue.push(data);
      void drain();
    };
    status("Preparing speech recognition on this device…");
    const prepareWhisper = () => asr.run({ type: "prepare", lang: hint });
    const preparation = useBilingual ? bilingual.run({ type: "prepare" }).catch(() => {
      useBilingual = false;
      if (!stopped && !failed) return prepareWhisper();
    }) : prepareWhisper();
    void preparation.then(() => {
      if (stopped || failed) return;
      ready = true;
      if (detecting) status("Automatic captions on");
      void drain();
    }).catch(unavailable);
  }

  function sample(frame: Float32Array) {
    if (stopped || !track.enabled || track.readyState !== "live") return;
    relay(frame);
    if (failed) return;
    // The relay owns the original frame until its packet is complete.
    const copy = frame.slice();
    if (detecting) detector?.postMessage(copy, [copy.buffer]);
    else {
      if (initialFrames.length >= 25) initialFrames.shift();
      initialFrames.push(copy);
    }
  }
  async function connect() {
    const context = meetingAudio();
    if (!context) throw Error("Audio unavailable");
    input = context.createMediaStreamSource(new MediaStream([track]));
    try {
      await context.audioWorklet.addModule("./mic-processor.js");
      if (stopped) return;
      // The worklet writes silence to its output. A connected output keeps the microphone graph rendering.
      node = new AudioWorkletNode(context, "vanii-mic", { channelCount: 1, channelCountMode: "explicit", outputChannelCount: [1] });
      node.port.onmessage = event => sample(event.data);
      input.connect(node);
      node.connect(context.destination);
    } catch {
      if (stopped) return;
      // Some mobile browsers disable worklets. Preserve both capture paths.
      processor = context.createScriptProcessor(4096, 1, 1);
      let frame = new Float32Array(3200), index = 0, phase = 0, sum = 0, count = 0;
      processor.onaudioprocess = event => {
        for (const v of event.inputBuffer.getChannelData(0)) {
          sum += v; count++; phase += 16000;
          if (phase < context!.sampleRate) continue;
          phase -= context!.sampleRate;
          frame[index++] = sum / count; sum = count = 0;
          if (index === frame.length) { sample(frame); frame = new Float32Array(3200); index = 0; }
        }
      };
      input.connect(processor); processor.connect(context.destination);
    }
  }
  void connect().catch(() => {
    if (!stopped) status("No microphone samples received. Check the selected input or restart the mic.");
  });
  try { startRecognition(); } catch { unavailable(); }
  return () => {
    stopped = true;
    detector?.terminate(); asr.close(); bilingual.close();
    input?.disconnect(); node?.port.close(); node?.disconnect(); processor?.disconnect();
    if (processor) processor.onaudioprocess = null;
    initialFrames.length = queue.length = 0;
  };
}
