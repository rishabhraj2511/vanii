"use client";
import { useEffect, useRef, useState } from "react";
import {
  X,
  AudioLines,
  Mic,
  Video,
  Languages,
  Hand,
  SlidersHorizontal,
} from "lucide-react";
import {
  Prefs,
  languages,
  enableTranslation,
  installLanguagePack,
  speak,
  unlockAudio,
  cancelSpeech,
} from "./studio";
export function Brand() {
  return (
    <span className="brand">
      <img src="./favicon.svg" alt="" />
      Vanii<span className="branddot">.</span>
    </span>
  );
}
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    ref.current?.showModal();
    const el = ref.current;
    return () => el?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={onClose}
      aria-label={title}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <article>
        <div className="line">
          <h2>{title}</h2>
          <button className="iconbtn" onClick={onClose} aria-label="Close">
            <X />
          </button>
        </div>
        {children}
      </article>
    </dialog>
  );
}
export function Choices({ p, set }: { p: Prefs; set: (p: Prefs) => void }) {
  const [note, setNote] = useState("");
  const [source, setSource] = useState(p.listener === "en" ? "hi" : "en");
  const [downloading, setDownloading] = useState(false);
  const field = (
    key: "speaker" | "listener" | "sign" | "mode" | "speed",
    label: string,
    items: Record<string, string>,
  ) => (
    <label>
      {label}
      <select
        value={p[key]}
        onChange={(e) => set({ ...p, [key]: e.target.value })}
      >
        {Object.entries(items).map(([k, v]) => (
          <option key={k} value={k}>
            {v}
          </option>
        ))}
      </select>
    </label>
  );
  return (
    <>
      <div className="fields">
        {field("speaker", "Speaking language", languages)}
        {field("listener", "Listening language", languages)}
        {field("sign", "Sign language", {
          ISL: "Indian Sign Language",
          ASL: "American Sign Language",
          BSL: "British Sign Language",
        })}
        {field("mode", "Communication mode", {
          Speech: "Speech",
          Text: "Text",
          Sign: "Sign language",
          Mixed: "Mixed",
        })}
      </div>
      <div className="audio-choice">
        <label>
          <input
            type="checkbox"
            checked={p.voice}
            onChange={(e) => {
              unlockAudio();
              cancelSpeech();
              set({
                ...p,
                voice: e.target.checked,
                original: !e.target.checked,
              });
            }}
          />
          Hear captions in {languages[p.listener]}
        </label>
        <button
          className="subbtn"
          type="button"
          onClick={async () => {
            try {
              unlockAudio();
              cancelSpeech();
              setNote("Playing voice…");
              const sample =
                new Intl.DisplayNames([p.listener], { type: "language" }).of(
                  p.listener,
                ) || languages[p.listener];
              await speak(sample, p.listener, p.speed);
              setNote("Voice test complete.");
            } catch (e) {
              setNote((e as Error).message);
            }
          }}
        >
          Test voice
        </button>
      </div>
      <small className="note">
        Playback uses a matching device voice or loads a voice from Vanii. Each
        speaker can enable speech captions in the room.
      </small>
      <details>
        <summary>Caption and audio preferences</summary>
        <div className="checks">
          {(
            [
              ["captions", "Show live captions"],
              ["large", "Larger captions"],
              ["contrast", "High-contrast captions"],

              ["original", "Play original audio"],
              [
                "exportText",
                "Allow my new group messages and captions in meeting reports",
              ],
            ] as const
          ).map(([k, l]) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={p[k]}
                onChange={(e) => set({ ...p, [k]: e.target.checked })}
              />
              {l}
            </label>
          ))}
        </div>
        {field("speed", "Translated voice speed", {
          "0.75": "Slower · 0.75×",
          "1": "Normal · 1×",
          "1.25": "Faster · 1.25×",
        })}
      </details>
      <label>
        Translate incoming speech from
        <select value={source} onChange={(e) => setSource(e.target.value)}>
          {Object.entries(languages).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </label>
      <button
        className="subbtn"
        type="button"
        onClick={async () => {
          setNote("Checking language pair…");
          try {
            setNote(await enableTranslation(source, p.listener));
          } catch {
            setNote("Translation model unavailable. Quick phrases still work.");
          }
        }}
      >
        <Languages size={16} />
        Enable device translation
      </button>
      {source !== p.listener &&
        [source, p.listener].every((lang) => ["en", "hi"].includes(lang)) && (
          <button
            className="subbtn"
            type="button"
            disabled={downloading}
            onClick={async () => {
              setDownloading(true);
              setNote("Preparing the translation model. Keep this tab open…");
              try {
                await installLanguagePack(source, p.listener);
                setNote(
                  languages[source] +
                    " to " +
                    languages[p.listener] +
                    " translation is ready in this tab.",
                );
              } catch {
                setNote(
                  "The language pack could not load. Check the network and available device memory, then retry.",
                );
              } finally {
                setDownloading(false);
              }
            }}
          >
            {downloading
              ? "Preparing language pack…"
              : "Load " +
                languages[source] +
                " → " +
                languages[p.listener] +
                " pack (about 120 MB)"}
          </button>
        )}
      <small className="note" role="status">
        {note}
      </small>
    </>
  );
}
export function DeviceCheck() {
  const v = useRef<HTMLVideoElement>(null),
    active = useRef<MediaStream | null>(null),
    live = useRef(true);
  const [note, setNote] = useState("Test a device before entering a room.");
  const [on, setOn] = useState(false);
  const ctx = useRef<AudioContext | null>(null),
    frame = useRef(0);
  const [level, setLevel] = useState(0);
  function stop() {
    active.current?.getTracks().forEach((t) => t.stop());
    active.current = null;
    cancelAnimationFrame(frame.current);
    void ctx.current?.close();
    ctx.current = null;
    if (v.current) v.current.srcObject = null;
  }
  useEffect(() => {
    live.current = true;
    return () => {
      live.current = false;
      stop();
    };
  }, []);
  async function test(kind: "camera" | "mic") {
    stop();
    setOn(false);
    setLevel(0);
    try {
      const stream = await navigator.mediaDevices.getUserMedia(
        kind === "camera" ? { video: true } : { audio: true },
      );
      if (!live.current) {
        stream.getTracks().forEach((t) => t.stop());
        return;
      }
      active.current = stream;
      setOn(true);
      if (kind === "camera" && v.current) v.current.srcObject = stream;
      if (kind === "mic") {
        const a = new AudioContext();
        ctx.current = a;
        const n = a.createAnalyser();
        a.createMediaStreamSource(stream).connect(n);
        const arr = new Uint8Array(n.fftSize);
        function sample() {
          n.getByteTimeDomainData(arr);
          setLevel(Math.min(100, Math.max(...arr.map((x) => Math.abs(x - 128))) * 3));
          frame.current = requestAnimationFrame(sample);
        }
        sample();
      }
      setNote(
        kind === "camera"
          ? "Camera preview is on."
          : "Microphone is on. Speak to test the level.",
      );
    } catch {
      setNote("Device unavailable. Check browser permissions and try again.");
    }
  }
  return (
    <>
      <div className="device">
        <Video />
        <video ref={v} autoPlay muted playsInline />
      </div>
      <p aria-live="polite">{note}</p>
      <meter aria-label="Microphone input level" max="100" value={level} />
      <div className="actions">
        <button onClick={() => test("camera")}>
          <Video size={17} />
          Camera
        </button>
        <button onClick={() => test("mic")}>
          <Mic size={17} />
          Microphone
        </button>
        {on && (
          <button
            onClick={() => {
              stop();
              setOn(false);
              setLevel(0);
              setNote("Device test stopped.");
            }}
          >
            Stop
          </button>
        )}
      </div>
    </>
  );
}
