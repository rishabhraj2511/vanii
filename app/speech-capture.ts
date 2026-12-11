import { LanguageWorker } from "./local-translator";
import { meetingAudio } from "./voice";

export type SpeechLine = { text: string; language: string; utterance: string; partial: boolean; revision?: number; source?: "sign" };
type Segment = { type: "partial" | "final"; samples: Float32Array; sequence: number };

export function captureSpeech(
  track: MediaStreamTrack, hint: string, transcript: (line: SpeechLine) => void,
  status: (message: string) => void, relay: (frame: Float32Array) => void,
) {
  const asr = new LanguageWorker();
  const hindi = new LanguageWorker("./hindi-speech.js", "classic");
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
    detector?.terminate(); asr.close(); hindi.close();
    queue.length = initialFrames.length = 0;
    status("Speech processing could not load. Check the connection and restart the mic.");
  }
  async function drain() {
    if (!ready || stopped || busy || failed) return;
    busy = true;
    try {
      while (queue.length && !stopped && !failed) {
        const segment = queue.shift()!;
        const revision = segment.samples.length;
        const partial = segment.type === "partial";
        // Read the complete Hindi clip with the same recognizer that produced the interim.
        // A short greeting often has too little audio for multilingual language detection.
        const hindiLine = hint === "hi" ? await hindi.result({ samples: segment.samples }) : undefined;
        if (stopped || failed) break;
        let line = hindiLine;
        if (!line || line.lang !== "hi" || !/\p{Script=Devanagari}/u.test(line.text)) {
          line = await asr.result({ type: "transcribe", samples: segment.samples, lang: hint });
          if (line.useHindi && !stopped && !failed) {
            line = hindiLine ?? await hindi.result({ samples: segment.samples });
          }
        }
        if (stopped || failed || !line.lang || !line.text) continue;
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
    const preparation = hint === "hi" ? hindi.run({ type: "prepare" }) : asr.run({ type: "prepare", lang: hint });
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
    detector?.terminate(); asr.close(); hindi.close();
    input?.disconnect(); node?.port.close(); node?.disconnect(); processor?.disconnect();
    if (processor) processor.onaudioprocess = null;
    initialFrames.length = queue.length = 0;
  };
}
