// The Hindi acoustic model writes Hindi words in Devanagari and keeps English names.
const runtime = "https://cdn.jsdelivr.net/gh/udgamlabs/shruti@dc06b81e93a368487118324788a3bede23530dfc/examples/browser/needle/";
const modelUrl = "https://huggingface.co/udgamlabs/Shruti/resolve/main/shruti.cact";
const checksum = "b189e954aaed4a9fd41acbad3ac05e486381e96325b22a4c695b9ea5153d7065";
importScripts(runtime + "needle.js");
let engine;

async function load() {
  const cache = await self.caches?.open("vanii-hindi-speech-v1").catch(() => null);
  const cached = await cache?.match(modelUrl);
  const model = cached || await fetch(modelUrl, { credentials: "omit" });
  if (!model.ok) throw Error("Hindi recognition download failed");
  const bytes = new Uint8Array(await model.arrayBuffer());
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  if (Array.from(digest, n => n.toString(16).padStart(2, "0")).join("") !== checksum) {
    await cache?.delete(modelUrl);
    throw Error("Incomplete Hindi speech model");
  }
  if (!cached && cache) await cache.put(modelUrl, new Response(bytes)).catch(() => {});
  const wasm = await fetch(runtime + "needle.wasm");
  if (!wasm.ok) throw Error("Speech engine download failed");
  const m = await createNeedle({ wasmBinary: await wasm.arrayBuffer() });
  const ptr = m._malloc(bytes.length);
  try {
    m.HEAPU8.set(bytes, ptr);
    if (m._needle_load(ptr, BigInt(bytes.length)) < 0) throw Error("Could not load Hindi recognition");
  } finally { m._free(ptr); }
  return m;
}

function recognize(m, samples) {
  const pcm = m._malloc(samples.byteLength), out = m._malloc(65536);
  try {
    m.HEAPU8.set(new Uint8Array(samples.buffer, samples.byteOffset, samples.byteLength), pcm);
    if (m._needle_transcribe(pcm, samples.length, 0, 0, 0, out, 65536) < 0)
      throw Error("Hindi recognition failed");
    const { text, language } = JSON.parse(m.UTF8ToString(out));
    return { text: (text || "").trim(), lang: language === "en" ? "en" : "hi" };
  } finally { m._free(out); m._free(pcm); }
}

self.onmessage = async ({ data, ports: [port] }) => {
  try {
    engine ||= load().catch(error => { engine = undefined; throw error; });
    const m = await engine;
    port.postMessage(data.samples ? recognize(m, data.samples) : { text: "" });
  } catch {
    port.postMessage({ error: "Hindi recognition could not load on this device. Restart the mic to retry." });
  } finally { port.close(); }
};
