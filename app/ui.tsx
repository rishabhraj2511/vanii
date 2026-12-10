"use client";
import { signLanguages } from "./studio";
import { useEffect, useRef, useState } from "react";
import {
  X,
  AudioLines,
  Mic,
  Video,
  Hand,
  SlidersHorizontal,
} from "lucide-react";
import {
  Prefs,
  languages,
  listeningLanguages,
  unlockAudio,
  cancelSpeech,
  prepareBrowserTranslation,
} from "./studio";
import { selectSpeaker, selectedSpeaker, testSpeaker } from "./speaker";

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
export function SpeakerTest() {
  const [tested, setTested] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  async function test(alternate = false) {
    setBusy(true);
    setMessage("Listen for two tones.");
    try {
      await testSpeaker(alternate);
      setMessage("If you heard both tones, this output is ready for the meeting.");
    } catch (error) { setMessage((error as Error).message); }
    finally { setBusy(false); setTested(true); }
  }
  return <div>
    <button type="button" className="subbtn" disabled={busy} onClick={() => void test()}>Test speaker</button>
    {tested && <button type="button" className="subbtn" disabled={busy} onClick={() => void test(true)}>Try other audio output</button>}
    <small className="note" role="status">{message}</small>
  </div>;
}

export function Choices({ p, set }: { p: Prefs; set: (p: Prefs) => void }) {
  const [note, setNote] = useState("");
  const [outputs, setOutputs] = useState<MediaDeviceInfo[]>([]);
  const [output, setOutput] = useState(selectedSpeaker);
  useEffect(() => {
    const devices = navigator.mediaDevices;
    if (!devices?.enumerateDevices || typeof HTMLMediaElement.prototype.setSinkId !== "function") return;
    let active = true;
    const refresh = async () => {
      const list = await devices.enumerateDevices().catch(() => []);
      if (active) setOutputs(list.filter(d => d.kind === "audiooutput" && d.deviceId && d.deviceId !== "default"));
    };
    void refresh();
    const update = () => setOutput(selectedSpeaker());
    devices.addEventListener("devicechange", refresh);
    window.addEventListener("vanii:output-change", update);
    return () => {
      active = false;
      devices.removeEventListener("devicechange", refresh);
      window.removeEventListener("vanii:output-change", update);
    };
  }, []);
  const field = (
    key: "speaker" | "listener" | "captionLanguage" | "sign" | "signInput" | "mode" | "speed",
    label: string,
    items: Record<string, string>,
  ) => (
    <label>
      {label}
      <select
        value={p[key]}
        onChange={(e) => {
          if (key === "listener") { unlockAudio(); cancelSpeech(); }
          const next = { ...p, [key]: e.target.value };
          if (key === "listener" || key === "captionLanguage") prepareBrowserTranslation(next);
          set(next);
        }}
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
        {field("listener", "Listening language", listeningLanguages)}
        {field("captionLanguage", "Caption language", languages)}
        {field("signInput", "I sign in", signLanguages)}
        {field("sign", "Sign language to watch", signLanguages)}
        {field("mode", "Communication mode", {
          Speech: "Speech",
          Text: "Text",
          Sign: "Sign language",
          Mixed: "Mixed",
        })}
      </div>
      <div className="audio-choice">
        {outputs.length > 0 && <label>Speaker
          <select value={output} onChange={async e => {
            const id = e.target.value;
            try { await selectSpeaker(id); setOutput(id); setNote(""); }
            catch (error) { setNote((error as Error).message); }
          }}>
            <option value="">System default</option>
            {outputs.map((d, index) => <option key={d.deviceId} value={d.deviceId}>{d.label || "Speaker " + (index + 1)}</option>)}
          </select>
        </label>}
        <SpeakerTest />
      </div>
      <small className="note">
        Vanii detects the language of each phrase. Your speaking language helps with short phrases. The first call downloads speech and translation models.
      </small>
      <details>
        <summary>Caption and audio preferences</summary>
        <div className="checks">
          {(
            [
              ["captions", "Show live captions"],
              ["large", "Larger captions"],
              ["contrast", "High-contrast captions"],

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
      <SpeakerTest />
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
