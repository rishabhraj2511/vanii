// Silero sees 32 ms of microphone audio at a time. Silence and fan noise must
// pass the same speech checks as any other sound before ASR receives a clip.
import * as ort from "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/ort.wasm.min.mjs";

const runtime = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0/dist/";
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = runtime;
const session = await ort.InferenceSession.create(
  "https://cdn.jsdelivr.net/npm/@ricky0123/vad-web@0.0.30/dist/silero_vad_v5.onnx",
  { executionProviders: ["wasm"] },
);
const rate = new ort.Tensor("int64", BigInt64Array.of(16000n), []);
let state = new ort.Tensor("float32", new Float32Array(256), [2, 1, 128]);
let tail = new Float32Array(64), remainder = new Float32Array(0);
let preRoll = [], clip = [], voiced = 0, quiet = 0, active = false, sequence = 0;
let queue = Promise.resolve();

function deliver(type) {
  const frames = type === "final" ? clip.slice(0, clip.length - Math.max(0, quiet - 3)) : clip;
  const samples = new Float32Array(frames.length * 512);
  frames.forEach((f, i) => samples.set(f, i * 512));
  self.postMessage({ type, samples, sequence }, [samples.buffer]);
}

async function analyze(frame) {
  const samples = new Float32Array(576);
  samples.set(tail); samples.set(frame, 64);
  tail = frame.slice(-64);
  const input = new ort.Tensor("float32", samples, [1, 576]);
  const out = await session.run({ input, state, sr: rate });
  state.dispose(); state = out.stateN;
  const probability = out.output.data[0];
  input.dispose(); out.output.dispose();
  if (!clip.length && probability < 0.65) {
    preRoll.push(frame);
    if (preRoll.length > 5) preRoll.shift();
    return;
  }
  if (!clip.length) { clip = preRoll; preRoll = []; sequence++; }
  clip.push(frame);
  if (probability >= 0.58) { voiced++; quiet = 0; }
  else if (probability < 0.36) quiet++;
  else quiet = 0;
  if (!active && voiced >= 7) { active = true; self.postMessage({ type: "start", sequence }); }
  // Keep clauses together for translation. While a person is still speaking,
  // send the growing line to readers without voicing it twice.
  if (active && (clip.length === 60 || (clip.length > 60 && (clip.length - 60) % 90 === 0)))
    deliver("partial");
  if (quiet < 14 && clip.length < 375) return;
  if (active && voiced >= 8) deliver("final");
  clip = []; preRoll = []; voiced = quiet = 0; active = false;
}
async function processFrame(block) {
  const samples = new Float32Array(remainder.length + block.length);
  samples.set(remainder); samples.set(block, remainder.length);
  let offset = 0;
  while (offset + 512 <= samples.length) {
    await analyze(samples.subarray(offset, offset + 512));
    offset += 512;
  }
  remainder = samples.slice(offset);
}
self.onmessage = ({ data }) => {
  queue = queue.then(() => processFrame(data)).catch(() => self.postMessage({ type: "error" }));
};
self.postMessage({ type: "ready" });
