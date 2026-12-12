import { LanguageWorker } from "./local-translator";
import { meetingFetch } from "./transport";

export const basePrefs = {
  name: "",
  speaker: "en",
  listener: "hi",
  captionLanguage: "hi",
  sign: "ISL",
  signInput: "ISL",
  mode: "Speech",
  captions: true,
  large: false,
  contrast: false,
  speed: "1",
  exportText: false,
};
export type Prefs = typeof basePrefs;
export type Session = {
  room: string;
  id: string;
  secret: string;
  host: boolean;
  title: string;
  name: string;
  cursor: number;
};
export type Member = { id: string; name: string; hand: number };
export type Message = {
  id: number;
  name: string;
  sender: string;
  kind: string;
  text: string;
  translated: string;
  lang: string;
  time: number;
  exportable: boolean;
  utterance?: string;
  revision?: number;
  source?: "sign";
};
export const languages: Record<string, string> = {
  en: "English",
  hi: "Hindi",
  bn: "Bengali",
  mr: "Marathi",
  ta: "Tamil",
  te: "Telugu",
  ur: "Urdu",
  gu: "Gujarati",
  kn: "Kannada",
  ml: "Malayalam",
  pa: "Punjabi",
  ar: "Arabic",
  fr: "French",
  de: "German",
  es: "Spanish",
  ja: "Japanese",
  pt: "Portuguese",
  zh: "Mandarin Chinese",
};
export const signLanguages: Record<string, string> = { ISL: "Indian Sign Language", ASL: "American Sign Language", BSL: "British Sign Language" };
export const listeningLanguages: Record<string, string> = { ...languages, original: "Original voices" };
export function restorePreferences(stored: Partial<Prefs>, name: string): Prefs {
  const restored = { ...basePrefs };
  for (const key of Object.keys(basePrefs) as (keyof Prefs)[]) {
    const value = stored[key];
    if (typeof value === typeof basePrefs[key]) Object.assign(restored, { [key]: value });
  }
  if (!Object.hasOwn(listeningLanguages, restored.listener)) restored.listener = basePrefs.listener;
  restored.captionLanguage = stored.captionLanguage || (languages[restored.listener] ? restored.listener : basePrefs.captionLanguage);
  restored.sign = Object.hasOwn(signLanguages, restored.sign) ? restored.sign : "ISL";
  restored.signInput = stored.signInput && Object.hasOwn(signLanguages, stored.signInput) ? stored.signInput : restored.sign;
  restored.name = restored.name || name;
  return restored;
}
export const phrases = [
  ["Hello", "नमस्ते", "hello"],
  ["Thank you", "धन्यवाद", "thanks"],
  ["Please", "कृपया", "please"],
  ["Yes", "हाँ", "yes"],
  ["No", "नहीं", "no"],
  ["Sorry", "माफ़ कीजिए", "sorry"],
  ["Welcome", "स्वागत है", "welcome"],
  ["Goodbye", "अलविदा", "goodbye"],
  ["Please repeat", "कृपया दोहराएँ"],
  ["Please slow down", "कृपया धीरे बोलें"],
  ["Can you hear me?", "क्या आप मुझे सुन सकते हैं?"],
  ["I have a question", "मेरा एक सवाल है"],
  ["Good morning", "सुप्रभात"],
  ["See you soon", "फिर मिलेंगे"],
  ["I understand", "मैं समझ गया"],
  ["Please type that", "कृपया इसे लिखें"],
];
export function readLocal<T>(key: string, fallback: T): T {
  try {
    return (
      JSON.parse(localStorage.getItem("vanii." + key) || "null") ?? fallback
    );
  } catch {
    return fallback;
  }
}
export function save(key: string, value: unknown) {
  try {
    localStorage.setItem("vanii." + key, JSON.stringify(value));
  } catch {}
}
export async function api(data: Record<string, unknown>) {
  const r = await meetingFetch("/api/studio", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(data),
  });
  if (!r.headers.get("content-type")?.includes("json"))
    throw Error("Meeting service is unavailable. Please retry.");
  const v: any = await r.json();
  if (r.status === 401) window.dispatchEvent(new Event("vanii:auth-required"));
  if (!r.ok)
    throw Object.assign(Error(v.error || "Request failed."), {
      status: r.status,
    });
  return v;
}
export const normalize = (s: string) =>
  s
    .toLowerCase()
    .trim()
    .replace(/[.,!?।]/g, "");
interface LocalTranslator {
  translate: (s: string) => Promise<string>;
}
const models = new Map<string, LocalTranslator>();
const preparing = new Set<string>();
// Browsers can start offline translator downloads only during a user gesture.
export function prepareBrowserTranslation(p: Prefs, sources: Iterable<string> = [p.speaker, "en", "hi"]) {
  const translator = (window as any).Translator;
  if (!translator || !navigator.userActivation?.isActive) return;
  for (const target of new Set([p.listener, p.captionLanguage])) {
    if (target === "original") continue;
    for (const source of sources) {
      const key = source + ":" + target;
      if (source === target || preparing.has(key) || models.has(key)) continue;
      const options = { sourceLanguage: source, targetLanguage: target };
      preparing.add(key);
      void translator.availability(options).then(async (state: string) => {
        if (state !== "unavailable") models.set(key, await translator.create(options));
      }).catch(() => {}).finally(() => preparing.delete(key));
    }
  }
}
async function translateOnDevice(text: string, from: string, to: string) {
  const key = from + ":" + to;
  let model = models.get(key);
  const translator = (window as any).Translator;
  if (!model && translator) {
    const options = { sourceLanguage: from, targetLanguage: to };
    if (await translator.availability(options) === "available") {
      model = await translator.create(options) as LocalTranslator;
      models.set(key, model);
    }
  }
  return model ? model.translate(text) : "";
}

export async function translate(text: string, from: string, to: string) {
  if (from === to) return "";
  if ([from, to].every(lang => lang === "hi" || lang === "en")) {
    const phrase = phrases.find(pair => normalize(pair[from === "en" ? 0 : 1]) === normalize(text));
    if (phrase) return phrase[to === "en" ? 0 : 1];
  }
  if (!(window as any).Translator && !models.has(from + ":" + to)) return "";
  // A native translator can leave availability or translation pending on first use.
  // Let speech continue with the worker if the browser does not answer in time.
  let timeout: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      translateOnDevice(text, from, to).catch(() => ""),
      new Promise<string>(resolve => { timeout = setTimeout(() => resolve(""), 2000); }),
    ]);
  } finally { clearTimeout(timeout); }
}
const languageWorker = new LanguageWorker();
const speechTranslations = new Map<string, Promise<string>>();
const warmedPairs = new Set<string>();

// Start loading the likely voice direction while people are joining. Other
// directions stay on demand, especially on metered connections.
export function prepareMeetingTranslation(p: Prefs) {
  const connection = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  if (connection?.saveData) return;
  const target = p.listener === "original" ? p.captionLanguage : p.listener;
  if (target !== "hi" && target !== "en") return;
  if (![p.speaker, p.captionLanguage, p.listener].includes("hi")) return;
  const source = target === "hi" ? "en" : "hi";
  const key = source + ":" + target;
  if (models.has(key) || warmedPairs.has(key)) return;
  warmedPairs.add(key);
  void languageWorker.run({ type: "warm", from: source, to: target }).catch(() => warmedPairs.delete(key));
}

// Single signs and short exchanges can be translated locally even while a
// larger sentence model is starting. Only match whole words and expressions.
const signWords: Record<string, string> = {
  help: "मदद", again: "फिर से", understand: "समझना", morning: "सुबह",
  tomorrow: "कल", today: "आज", meet: "मिलना", meeting: "बैठक", time: "समय",
  question: "सवाल", repeat: "दोहराएँ", slow: "धीरे", see: "देखना", later: "बाद में",
  hear: "सुनना", name: "नाम", work: "काम", finish: "समाप्त", friend: "दोस्त",
  good: "अच्छा", ten: "दस", country: "देश", ask: "पूछना", speak: "बोलना",
  learn: "सीखना", wait: "इंतज़ार कीजिए", stop: "रुकिए", ready: "तैयार",
  start: "शुरू करें", water: "पानी", thanks: "धन्यवाद", hi: "नमस्ते",
};
const greetings = phrases.slice(0, 8).concat([["Thanks", "धन्यवाद"], ["Hi", "नमस्ते"]]);

function quickSpeech(text: string, from: string, to: string) {
  if (!((from === "en" && to === "hi") || (from === "hi" && to === "en"))) return "";
  const source = from === "en" ? 0 : 1;
  let rest = normalize(text).replace(/\s+/g, " ").trim();
  if (from === "en" && Object.hasOwn(signWords, rest)) return signWords[rest];
  const output: string[] = [];
  while (rest) {
    const pair = greetings.find(item => (rest + " ").startsWith(normalize(item[source]) + " "));
    if (!pair) return "";
    output.push(pair[1 - source]);
    rest = rest.slice(normalize(pair[source]).length).trimStart();
  }
  return output.join(", ");
}

export function speechText(text: string, from: string, to: string) {
  if (from === to) return Promise.resolve(text);
  const quick = quickSpeech(text, from, to);
  if (quick) return Promise.resolve(quick);
  const key = JSON.stringify([text, from, to]);
  const cached = speechTranslations.get(key);
  if (cached) return cached;

  // Share a result across live captions, final captions, voice and sign playback.
  const result = translate(text, from, to).then(value =>
    value || languageWorker.run({ type: "translate", text, from, to })
  ).catch(error => {
    if (speechTranslations.get(key) === result) speechTranslations.delete(key);
    throw error;
  });
  speechTranslations.set(key, result);
  if (speechTranslations.size > 128) speechTranslations.delete(speechTranslations.keys().next().value!);
  return result;
}
export function closeLanguageModels() {
  languageWorker.close();
  speechTranslations.clear();
  warmedPairs.clear();
}
export { speak, unlockAudio, cancelSpeech } from "./voice";
export function parseCode(value: string) {
  let s = value.trim();
  try {
    s = new URL(s).searchParams.get("join") || s;
  } catch {}
  return (
    s
      .replace(/[^a-z0-9]/gi, "")
      .toUpperCase()
      .match(/.{1,4}/g)
      ?.join("-") || ""
  );
}
