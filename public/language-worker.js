// Models run on this device. Only model assets are fetched from the CDN.
import { env, pipeline } from "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js";

env.allowLocalModels = false;
env.backends.onnx.wasm.numThreads = 1;
const models = new Map();
const targetTags = {
  hi: "hin", bn: "ben", mr: "mar", ta: "tam", te: "tel", ur: "urd",
  gu: "guj", kn: "kan", ml: "mal", pa: "pan_Guru", ar: "ara", fr: "fra",
  de: "deu", es: "spa", ja: "jpn", pt: "por", zh: "cmn_Hans",
};
const revisions = {
  "opus-mt-hi-en": "99853100ed9d932987a6816e8cf7b1b6742a6116",
  "opus-mt-en-hi": "7aad72006a1588a9c3485ed6203aed99eebbc872",
};
function model(task, name) {
  if (!models.has(name)) {
    const loading = pipeline(task, "Xenova/" + name, {
      device: "wasm", dtype: "q8", revision: revisions[name] || "main",
    }).catch(error => { models.delete(name); throw error; });
    models.set(name, loading);
  }
  return models.get(name);
}
async function translate(text, from, to) {
  if (from === to) return text;
  if (from !== "en" && to !== "en")
    return translate(await translate(text, from, "en"), "en", to);
  const pair = from === "hi" || to === "hi" ? from + "-" + to : from === "en" ? "en-mul" : "mul-en";
  if (pair === "en-mul" && !targetTags[to]) throw Error("Unsupported translation target");
  const pipe = await model("translation", "opus-mt-" + pair);
  const input = pair === "en-mul" ? ">>" + targetTags[to] + "<< " + text : text;
  const [result] = await pipe(input, { max_new_tokens: 192, num_beams: 2 });
  if (!result.translation_text?.trim()) throw Error("Empty translation");
  return result.translation_text.trim();
}
let queue = Promise.resolve();
self.onmessage = ({ data, ports: [port] }) => {
  queue = queue.then(async () => {
    try {
      let text;
      if (data.type === "translate") text = await translate(data.text, data.from, data.to);
      else {
        const pipe = await model("automatic-speech-recognition", "whisper-tiny");
        text = data.type === "prepare" ? "" : (await pipe(data.samples, {
          language: data.lang, task: "transcribe", max_new_tokens: 160,
        })).text.trim();
      }
      port.postMessage({ text });
    } catch {
      port.postMessage({ error: "The language model could not run. Check the connection and available device memory." });
    } finally {
      port.close();
    }
  });
};
