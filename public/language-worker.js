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
// Read the acoustic language token before selecting the transcription task.
// Transformers.js 3 otherwise defaults an unspecified source language to English.
async function transcribe(pipe, samples, hint) {
  const { input_features } = await pipe.processor(samples);
  const cfg = pipe.model.generation_config;
  const choices = Object.entries(cfg.lang_to_id);
  let language, useHindi = false, uncertain = false, logProbability = 0, count = 0;
  function constrain(ids, scores) {
    const step = ids[0].length;
    const logits = scores.data;
    let forced;
    if (step === 1) {
      const ranked = choices.map(([tag, id]) => ({
        code: tag.slice(2, -2), id, score: logits[id],
      })).sort((a, b) => b.score - a.score);
      const best = ranked[0];
      const hinted = ranked.find(choice => choice.code === hint);
      const chosen = hinted && best.score - hinted.score < 1.4 ? hinted : best;
      // Hindi and Urdu overlap acoustically. Keep the speaker's script preference.
      useHindi = chosen.code === "hi" || (chosen.code === "ur" && hint !== "ur") ||
        (hint === "hi" && ["mr", "ne", "pa"].includes(chosen.code) && hinted && best.score - hinted.score < 3);
      language = useHindi ? "hi" : chosen.code;
      // No-speech is a separate decoder token (immediately before no-timestamps).
      uncertain = logits[cfg.no_timestamps_token_id - 1] > best.score;
      forced = useHindi ? cfg.eos_token_id : chosen.id;
    } else if (step === 2) forced = cfg.task_to_id.transcribe;
    else if (step === 3) forced = cfg.no_timestamps_token_id;
    else {
      // Timestamp and language tokens have no place in the body of a subtitle.
      logits.fill(-Infinity, cfg.decoder_start_token_id);
      let max = -Infinity;
      for (const x of logits) if (x > max) max = x;
      let sum = 0;
      for (const x of logits) if (x > max - 16) sum += Math.exp(x - max);
      logProbability -= Math.log(sum);
      count++;
    }
    if (forced !== undefined) { logits.fill(-Infinity); logits[forced] = 0; }
    return scores;
  }
  const tokens = await pipe.model.generate({
    inputs: input_features, decoder_input_ids: [cfg.decoder_start_token_id],
    logits_processor: [constrain], begin_suppress_tokens: null,
    do_sample: false, num_beams: 1, max_new_tokens: Math.min(120, Math.ceil(samples.length / 16000 * 12) + 10),
  });
  if (useHindi) return { text: "", lang: "hi", useHindi: !uncertain };
  const text = pipe.tokenizer.batch_decode(tokens, { skip_special_tokens: true })[0].trim();
  if (uncertain || !count || logProbability / count < -1.05 ||
      !text || /^[\s[(（【].*[)\]）】]$/u.test(text) || /(.{5,})(?:\1){3,}/u.test(text))
    return { text: "", lang: language };
  return { text, lang: language };
}
let queue = Promise.resolve();
self.onmessage = ({ data, ports: [port] }) => {
  // A speculative download must not block another language on the request queue.
  if (data.type === "warm") {
    model("translation", "opus-mt-" + data.from + "-" + data.to)
      .then(() => port.postMessage({ text: "" }), () => port.postMessage({ error: "Download failed" }))
      .finally(() => port.close());
    return;
  }
  queue = queue.then(async () => {
    try {
      if (data.type === "translate") {
        port.postMessage({ text: await translate(data.text, data.from, data.to) });
      } else {
        const pipe = await model("automatic-speech-recognition", data.lang === "hi" ? "whisper-tiny" : "whisper-base");
        const line = data.type === "prepare" ? { text: "" } : await transcribe(pipe, data.samples, data.lang);
        port.postMessage(line);
      }
    } catch {
      port.postMessage({ error: "The language model could not run. Check the connection and available device memory." });
    } finally {
      port.close();
    }
  });
};
