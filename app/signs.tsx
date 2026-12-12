"use client";
import { useEffect, useRef, useState } from "react";
import dictionary from "./sign-dictionary.json";
import { Message, signLanguages, speechText } from "./studio";

const dictionaries: Record<string, Record<string, string>> = dictionary;
const commonSigns: Record<string, string> = { hi: "hello", thanks: "thank you" };

type Clip = { word: string; url?: string };
function clipsFor(english: string, language: string): Clip[] {
  const words = english.toLowerCase().match(/[a-z]+(?:'[a-z]+)?|[0-9]+/g) || [];
  const signs = dictionaries[language] || {};
  const clips: Clip[] = [];
  for (let i = 0; i < words.length; i++) {
    const pair = words[i] + " " + words[i + 1];
    const word = signs[pair] ? (i++, pair) : (commonSigns[words[i]] ?? words[i]);
    clips.push({ word, url: signs[word] });
  }
  return clips;
}
function SignVideo({ clip, done }: { clip: Clip; done?: () => void }) {
  const [failed, setFailed] = useState(false);
  return <div className="sign-video">
    {!failed && clip.url && <video src={clip.url} aria-label={"Sign for " + clip.word} muted autoPlay playsInline controls
      onEnded={done} onError={() => setFailed(true)} />}
    <strong>{clip.word}</strong>
    {failed && <span>Video unavailable. {done && <button onClick={done}>Continue</button>}</span>}
  </div>;
}
export function SignStudio({ preferred }: { preferred: string }) {
  const [lang, setLang] = useState(preferred);
  const [word, setWord] = useState("hello");
  const signs = dictionaries[lang];
  return <div className="sign-panel">
    <label>Dictionary<select value={lang} onChange={e => { setLang(e.target.value); setWord("hello"); }}>
      {Object.entries(signLanguages).map(([code, name]) => <option key={code} value={code}>{name}</option>)}
    </select></label>
    <label>Word or phrase<select value={word} onChange={e => setWord(e.target.value)}>
      {Object.keys(signs).sort().map(term => <option key={term}>{term}</option>)}
    </select></label>
    <SignVideo key={lang + word} clip={{ word, url: signs[word] }} />
  </div>;
}
type SignedLine = { id: number; name: string; english: string };
export function SignPlayback({ messages, language }: { messages: Message[]; language: string }) {
  const [queue, setQueue] = useState<SignedLine[]>([]);
  const [index, setIndex] = useState(0);
  const seen = useRef(new Set<number>());
  const chain = useRef(Promise.resolve());
  const joined = useRef(Date.now());
  const active = useRef(true);
  const [note, setNote] = useState("");
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);
  useEffect(() => {
    for (const line of messages) {
      if (line.kind !== "caption" || line.time < joined.current - 1000 || seen.current.has(line.id)) continue;
      seen.current.add(line.id);
      if (seen.current.size > 500) seen.current.delete(seen.current.values().next().value!);
      const english = speechText(line.text, line.lang, "en").catch(() => "");
      chain.current = chain.current.then(async () => {
        const phrase = await english;
        if (!active.current) return;
        if (!phrase) { setNote("Sign lookup unavailable for this phrase."); return; }
        setQueue(prev => [...prev, { id: line.id, name: line.name, english: phrase }]);
      });
    }
  }, [messages, language]);
  const current = queue[0];
  const clips = current ? clipsFor(current.english, language) : [];
  const advance = () => {
    if (!current) return;
    if (index + 1 < clips.length) setIndex(index + 1);
    else { setIndex(0); setQueue(prev => prev.slice(1)); }
  };
  // Keep uncovered words visible briefly between dictionary clips.
  const clip = clips[index];
  useEffect(() => {
    if (!clip || clip.url) return;
    const timer = setTimeout(advance, 700);
    return () => clearTimeout(timer);
  }, [current?.id, index, clip?.url, language]);
  return <section className="sign-panel" aria-label="Live sign language">
    <strong>{signLanguages[language]} · Live dictionary signs</strong>
    {current && clip ? <><small>{current.name} · {clips.map(c => c.word).join(" ")}</small>
      {clip.url ? <SignVideo key={current.id + ":" + language + ":" + index} clip={clip} done={advance} />
        : <span>{clip.word} · No dictionary clip</span>}
      <button onClick={() => { setIndex(0); setQueue(prev => prev.slice(1)); }}>Skip phrase</button></>
      : <small>{note || "Signed words appear here when someone speaks or signs."}</small>}
  </section>;
}

type Training = { word: string; start: number; done: (success: boolean) => void };
type Reader = (video: HTMLVideoElement, language: string, sign: (word: string) => void,
  ready: (words: string[]) => void, signal: AbortSignal, training: { current: Training | null }) => Promise<void>;
export function SignInput({ track, language, send }: {
  track: MediaStreamTrack | null; language: string; send: (word: string) => void;
}) {
  const [enabled, setEnabled] = useState(false);
  const [status, setStatus] = useState("");
  const training = useRef<Training | null>(null);
  const [words, setWords] = useState<string[]>([]);
  const [custom, setCustom] = useState("");
  const [recording, setRecording] = useState(false);
  const [word, setWord] = useState("hello");
  const label = word || custom.trim().toLowerCase().replace(/\s+/g, " ");
  const callback = useRef(send);
  callback.current = send;
  useEffect(() => {
    setWords([]); setRecording(false); training.current = null;
    if (!track || !enabled) return;
    const cancel = new AbortController();
    const video = document.createElement("video");
    video.muted = true; video.playsInline = true;
    video.srcObject = new MediaStream([track]);
    setStatus("Loading camera sign recognition…");
    async function start() {
      await video.play();
      const moduleUrl = new URL("./sign-camera.js", document.baseURI).href;
      const { readSigns }: { readSigns: Reader } = await import(/* @vite-ignore */ moduleUrl);
      await readSigns(video, language, word => {
        if (!cancel.signal.aborted) { callback.current(word); setStatus("Signed · " + word); }
      }, supported => { setWords(supported.sort()); setStatus("Ready · Sign one word, then lower your hands."); }, cancel.signal, training);
    }
    void start().catch(() => { if (!cancel.signal.aborted) {
      setStatus("Camera recognition could not start. Check the connection and try again."); setEnabled(false);
    } });
    return () => { cancel.abort(); video.pause(); video.srcObject = null; };
  }, [enabled, track, language]);
  return <section className="sign-panel" aria-label="Camera sign input">
    <strong>Sign with your camera · {language}</strong>
    <small>Keep your hands and upper body in view. Lower your hands between signs.</small>
    {words.length > 0 && <details>
      <summary>{words.length} supported signs</summary>
      <p>{words.join(", ")}</p>
    </details>}
    <button disabled={!track} aria-pressed={enabled && !!track} onClick={() => {
      setEnabled(!enabled); setStatus("");
    }}>{!track ? "Start camera to sign" : enabled ? "Stop sign recognition" : "Recognize my signs"}</button>
    {track && status && <small role="status">{status}</small>}
    {words.length > 0 && enabled && track && <details><summary>Teach a sign for this call</summary>
      <label>Word or phrase<select disabled={recording} value={word} onChange={e => setWord(e.target.value)}>
        {Object.keys(dictionaries[language]).sort().map(term => <option key={term}>{term}</option>)}
        <option value="">Custom phrase</option>
      </select></label>
      {!word && <label>English meaning
        <input value={custom} maxLength={80} disabled={recording} placeholder="Please share your screen"
          onChange={event => setCustom(event.target.value)} />
      </label>}
      <button disabled={recording || !/[a-z]/i.test(label)} onClick={() => {
        setRecording(true); setStatus("Get ready. Sign once over the next three seconds.");
        training.current = { word: label, start: performance.now() + 600, done: ok => {
          if (ok) setWords(prev => [...new Set([...prev, label])].sort());
          setRecording(false); setStatus(ok ? "Example learned · " + label : "No clear hand movement. Try the example again.");
        } };
      }}>Record example</button>
    </details>}
  </section>;
}
