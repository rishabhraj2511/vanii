"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Captions,
  Maximize2,
  Minimize2,
  MessageSquare,
  TextQuote,
  Copy,
  Hand,
  Languages,
  Mic,
  MicOff,
  MonitorUp,
  PhoneOff,
  Pin,
  Send,
  Smile,
  Users,
  Video,
  VideoOff,
} from "lucide-react";
import { SignInput, SignPlayback } from "./signs";
import { Brand, Choices, Modal } from "./ui";
import {
  api,
  languages,
  listeningLanguages,
  Member,
  Message,
  Prefs,
  Session,
  speechText,
  closeLanguageModels,
  prepareMeetingTranslation,
  speak,
  unlockAudio,
  cancelSpeech,
  translate,
} from "./studio";
import { captureSpeech, type SpeechLine } from "./speech-capture";
import { MeetingAudio } from "./meeting-audio";
import { closeVoice, meetingAudio } from "./voice";
import { speakerBlocked } from "./speaker";
import { useCaptions } from "./use-captions";
import { MeetingMedia } from "./rtc";
import { meetingFetch } from "./transport";
import { invitation } from "./schedule-data";
import type { FinishedMeeting } from "./report";
import { relayScreen } from "./screen-relay";
function Tile({
  name,
  stream,
  local,
  frame,
  raised,
  pinned,
  pin,
}: {
  name: string;
  stream?: MediaStream | null;
  local?: boolean;
  frame?: string;
  raised: boolean;
  pinned: boolean;
  pin: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    if (video.current) {
      video.current.srcObject = stream || null;
      if (stream) void video.current.play().catch(() => {});
    }
  }, [stream]);
  return (
    <div className={"tile " + (pinned ? "pinned" : "")}>
      <div className="initial">{name.slice(0, 1).toUpperCase()}</div>
      <video autoPlay playsInline muted ref={video} />
      {frame && (
        <img
          className="screen-frame"
          src={frame}
          alt={"Screen shared by " + name}
        />
      )}
      <b>
        {name}
        {local ? " · You" : ""}
        {raised ? " ✋" : ""}
      </b>
      <button
        onClick={pin}
        aria-label={(pinned ? "Unpin " : "Pin ") + name}
        aria-pressed={pinned}
      >
        <Pin size={15} />
      </button>
    </div>
  );
}
function LiveCaption({ line, text, prefs, expire }: { line: Message; text: string | undefined; prefs: Prefs; expire: (id: number) => void }) {
  const previous = useRef<{ language: string; utterance?: string; text: string } | null>(null);
  useEffect(() => {
    if (text) previous.current = { language: prefs.captionLanguage, utterance: line.utterance, text };
    if (text === undefined) return;
    const timer = setTimeout(() => expire(line.id), line.kind === "caption_partial" ? 6500 : 10000);
    return () => clearTimeout(timer);
  }, [line, text, prefs.captionLanguage, expire]);
  const last = previous.current;
  const display = text ?? (last?.language === prefs.captionLanguage && last.utterance === line.utterance ? last.text : undefined);
  return prefs.captions ? <div className={"caption " + (prefs.large ? "big " : "") + (prefs.contrast ? "contrast" : "")} aria-live="polite">
    <small>{line.name} · {languages[prefs.captionLanguage]}</small>
    <strong lang={prefs.captionLanguage}>{display === "" ? "Caption translation unavailable" : display ?? "Translating…"}</strong>
  </div> : null;
}

export function Room({
  session: s,
  prefs: p,
  setPrefs,
  onDone,
}: {
  session: Session;
  prefs: Prefs;
  setPrefs: (p: Prefs) => void;
  onDone: (info: FinishedMeeting) => void;
}) {
  const [members, setMembers] = useState<Member[]>([
    { id: s.id, name: s.name, hand: 0 },
  ]);
  const [host, setHost] = useState(s.host ? s.id : "");
  const [streams, setStreams] = useState<Record<string, MediaStream | null>>({});
  const [frames, setFrames] = useState<Record<string, string>>({});
  const [usingRelay, setUsingRelay] = useState(false);
  const [local, setLocal] = useState<MediaStream | null>(null);
  const [flags, setFlags] = useState({ audio: false, camera: false, screen: false });
  const [busy, setBusy] = useState(false);
  const [pinned, setPinned] = useState("");
  const [messages, setMessages] = useState<Message[]>([]);
  const [text, setText] = useState("");
  const [panel, setPanel] = useState(
    p.mode === "Sign" || p.mode === "Mixed" ? "Captions" : "Chat",
  );
  const [modal, setModal] = useState("");
  const [notice, setNotice] = useState("");
  const [reaction, setReaction] = useState("");
  const [spoken, setSpoken] = useState("");
  const [micStatus, setMicStatus] = useState("");
  const [blockedAudio, setBlockedAudio] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [lastVoice, setLastVoice] = useState<{ text: string; language: string } | null>(null);
  const [live, setLive] = useState<Message[]>([]);
  const captionText = useCaptions(messages, p.captionLanguage, live);
  useEffect(() => {
    if (members.length > 1) prepareMeetingTranslation(p);
  }, [members.length, p]);
  const voiceQueue = useRef(Promise.resolve());
  const expire = useCallback((id: number) => setLive(prev => prev.filter(line => line.id !== id)), []);
  const [waiting, setWaiting] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [focusView, setFocusView] = useState(false);
  const voiceEpoch = useRef(0);
  const roomAudio = useRef<MeetingAudio | null>(null);
  const media = useRef<MeetingMedia | null>(null),
    pref = useRef(p),
    started = useRef(Date.now()),
    seen = useRef(new Set([s.id])),
    finished = useRef(false),
    callback = useRef(onDone),
    timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
    feed = useRef<HTMLDivElement>(null),
    followFeed = useRef(true);
  pref.current = p;
  callback.current = onDone;
  const shared = useRef<Message[]>([]);

  const post = (action: string, data: object = {}) =>
    api({ ...s, action, exportable: pref.current.exportText, ...data });
  function finish() {
    if (finished.current) return;
    finished.current = true;
    callback.current({
      title: s.title,
      room: s.room,
      duration: Math.max(1, Math.round((Date.now() - started.current) / 60000)),
      time: started.current,
      people: seen.current.size,
      records: shared.current.filter((x) => x.exportable).map(x => ({ ...x,
        translated: x.kind === "caption" && x.lang !== p.captionLanguage ? captionText(x) || "" : x.translated })),
    });
  }
  useEffect(() => {
    let alive = true,
      timeout: ReturnType<typeof setTimeout>,
      cursor = s.cursor,
      screenSince = 0;
    const audio = new MeetingAudio(() => pref.current, post, msg => { if (alive) setNotice(msg); });
    roomAudio.current = audio;
    const context = meetingAudio();
    const checkAudio = () => setBlockedAudio(speakerBlocked() || meetingAudio()?.state !== "running");
    window.addEventListener("vanii:speaker", checkAudio);
    const resumeAudio = () => {
      if (document.visibilityState === "visible" && context && context.state !== "running")
        void context.resume().then(checkAudio, checkAudio);
    };
    checkAudio();
    document.addEventListener("visibilitychange", resumeAudio);
    window.addEventListener("pointerdown", resumeAudio);
    context?.addEventListener("statechange", checkAudio);
    const names = new Map<string, string>();
    let temporaryId = 0;
    const rtc = new MeetingMedia(
      s.id,
      (to, data) => post("signal", { target: to, data }),
      (id, stream, connected) => {
        if (alive) {
          audio.direct(id, stream, connected);
          setStreams(prev => prev[id] === stream ? prev : { ...prev, [id]: stream });
        }
      },
      (id, line) => {
        const name = names.get(id);
        if (alive && name) deliverCaption({ id: --temporaryId, sender: id, name, kind: line.partial ? "caption_partial" : "caption",
          text: line.text, lang: line.language, utterance: line.utterance, revision: line.revision, source: line.source,
          translated: "", time: Date.now(), exportable: false });
      },
      (msg) => {
        if (alive) setNotice(msg);
      },
    );
    media.current = rtc;
    const finalized = new Set<string>();
    const revisions = new Map<string, number>();
    let chatDeliveries = Promise.resolve();
    function deliverCaption(item: Message) {
      if (item.sender === s.id) return;
      const key = item.sender + ":" + (item.utterance || item.id);
      if (finalized.has(key)) return;
      if (item.kind === "caption_partial") {
        const previous = revisions.get(key);
        const revision = Number(item.revision) || item.text.length;
        if (previous !== undefined && previous >= revision) return;
        revisions.set(key, revision);
        if (revisions.size > 500) revisions.delete(revisions.keys().next().value!);
      } else {
        revisions.delete(key);
        finalized.add(key);
        if (finalized.size > 500) finalized.delete(finalized.values().next().value!);
        setMessages(prev => [...prev.slice(-299), item]);
      }
      setLive(prev => [...prev.filter(line => line.sender !== item.sender), item]);
      if (item.kind === "caption_partial") return;
      const q = pref.current;
      if (q.listener === "original" && item.source !== "sign") return;
      const target = q.listener === "original" ? q.speaker : q.listener;
      const epoch = voiceEpoch.current;
      setSpoken("Preparing " + languages[target] + " audio for " + item.name + "…");
      const voiceText = speechText(item.text, item.lang, target).then(
        value => ({ ok: true as const, value }), () => ({ ok: false as const }));
      const stillListening = () => alive && epoch === voiceEpoch.current && pref.current.listener === q.listener;
      voiceQueue.current = voiceQueue.current.then(async () => {
        if (!stillListening()) return;
        const result = await voiceText;
        if (!stillListening()) return;
        if (!result.ok) throw Error("Voice translation could not load for " + languages[target] + ". Check your connection or choose Original voices.");
        setLastVoice({ text: result.value, language: target });
        await speak(result.value, target, pref.current.speed, () => {
          if (stillListening()) setSpoken(item.name + " · Playing in " + languages[target]);
        });
        if (stillListening()) setSpoken("");
      }).catch(error => { if (stillListening()) { setSpoken(""); setNotice(error.message); } });
    }
    async function poll() {
      try {
        const data = await post("poll", { cursor, screenSince });
        if (!alive) return;
        setWaiting(false);
        setMembers(data.members);
        names.clear();
        for (const m of data.members) names.set(m.id, m.name);
        setHost(data.host);
        const active = new Set<string>(
          data.screens?.map((f: { sender: string }) => f.sender),
        );
        const updates: { sender: string; jpeg: string; updated: number }[] =
          data.frames || [];
        for (const f of updates) screenSince = Math.max(screenSince, f.updated);
        setFrames((previous) => {
          if (
            !updates.length &&
            Object.keys(previous).every((id) => active.has(id))
          )
            return previous;
          const next = Object.fromEntries(
            Object.entries(previous).filter(([id]) => active.has(id)),
          );
          updates.forEach((f) => {
            next[f.sender] = f.jpeg;
          });
          return next;
        });
        const ids = new Set<string>(data.members.map((m: Member) => m.id));
        for (const [id, peer] of rtc.peers) {
          if (!ids.has(id)) {
            peer.pc.close();
            rtc.peers.delete(id);
            setStreams((prev) => ({ ...prev, [id]: null }));
          }
        }
        audio.retain(ids);
        for (const id of ids) if (id !== s.id) void rtc.checkAudio(id);
        void audio.announce([...ids].filter(id => id !== s.id)).catch(() => {});
        for (const m of data.members) {
          seen.current.add(m.id);
          if (m.id !== s.id && s.id > m.id) {
            try {
              await rtc.peer(m.id, true);
            } catch {
              setNotice("Direct media is unavailable. Vanii will try the audio relay.");
            }
          }
        }
        for (const e of data.events) {
          if (!alive) return;
          const body = JSON.parse(e.body);
          cursor = e.id;
          if (e.kind === "audio") {
            if (ids.has(e.sender)) await audio.receive(e.sender, body).catch(() => {});
            continue;
          }
          if (e.kind === "signal" && body.voiceProfile) {
            if (ids.has(e.sender)) await audio.profile(e.sender, body.voiceProfile).catch(() => {});
            continue;
          }
          if (e.kind === "signal") {
            if (ids.has(e.sender)) {
              try {
                await rtc.signal(e.sender, body);
              } catch {
                setNotice(
                  "A media connection could not be established. Chat is available.",
                );
              }
            }
            continue;
          }
          if (e.kind === "reaction") {
            setReaction(e.name + " " + body.text);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => setReaction(""), 4500);
            continue;
          }
          const q = pref.current;
          const item: Message = { id: e.id, kind: e.kind, name: e.name, sender: e.sender,
            text: body.text, lang: body.lang, translated: "", time: e.created, exportable: body.exportable === true, utterance: body.utterance, revision: body.revision, source: body.source };
          if (item.exportable) shared.current.push(item);
          if (e.kind === "chat") {
            const result = q.listener === "original" ? "" : translate(item.text, item.lang, q.listener).catch(() => "");
            chatDeliveries = chatDeliveries.then(async () => {
              item.translated = await result;
              if (alive) setMessages(prev => [...prev.slice(-299), item]);
            });
            continue;
          }
          if (item.kind === "caption_partial" || item.kind === "caption") deliverCaption(item);

        }
      } catch (e) {
        if (!alive) return;
        if ((e as any).status === 410) {
          finish();
          return;
        }
        setWaiting(true);
      }
      if (alive) timeout = setTimeout(poll, names.size > 1 ? 400 : 850);
    }
    void poll();
    function pagehide() {
      void meetingFetch("/api/studio", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ...s, action: "leave" }),
        keepalive: true,
      }).catch(() => {});
    }
    window.addEventListener("pagehide", pagehide);
    return () => {
      alive = false;
      clearTimeout(timeout);
      clearTimeout(timer.current);
      window.removeEventListener("pagehide", pagehide);
      rtc.close();
      media.current = null;
      document.removeEventListener("visibilitychange", resumeAudio);
      window.removeEventListener("pointerdown", resumeAudio);
      context?.removeEventListener("statechange", checkAudio);
      window.removeEventListener("vanii:speaker", checkAudio);
      audio.close(); roomAudio.current = null;
      closeVoice(); closeLanguageModels();
    };
  }, [s.id]);
  useEffect(() => {
    if (feed.current && followFeed.current)
      feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages.length, panel]);
  function publishLine(line: SpeechLine) {
    media.current?.broadcastCaption(line);
    void action(line.partial ? "caption_partial" : "caption", {
      text: line.text, lang: line.language, utterance: line.utterance, revision: line.revision, source: line.source,
    });
  }
  useEffect(() => {
    const track = media.current?.audio;
    const audio = roomAudio.current;
    if (!flags.audio || !track || !audio) { setMicStatus(""); return; }
    setMicStatus("Starting automatic captions…");
    const stop = captureSpeech(track, p.speaker, publishLine, setMicStatus, frame => {
      audio.capture(frame);
      let power = 0;
      for (const value of frame) power += value * value;
      setMicLevel(Math.min(10, Math.round(Math.sqrt(power / frame.length) * 55)));
    });
    return () => { stop(); audio.resetCapture(); };
  }, [flags.audio, p.speaker, s.id]);
  useEffect(() => {
    voiceEpoch.current++;
    voiceQueue.current = Promise.resolve();
    cancelSpeech();
    setSpoken("");
    setLastVoice(null);
    roomAudio.current?.refresh();
  }, [p.listener]);
  useEffect(() => {
    const track = media.current?.screen;
    if (!usingRelay || !flags.screen || !track) return;
    return relayScreen(track, (jpeg) => post("screen", { jpeg }), setNotice);
  }, [usingRelay, flags.screen, s.id]);
  const refresh = () => {
    const r = media.current;
    if (!r) return;
    setFlags({ audio: !!r.audio, camera: !!r.camera, screen: !!r.screen });
    if (!r.screen) setUsingRelay(false);
    const t = r.screen || r.camera;
    setLocal(t ? new MediaStream([t]) : null);
  };
  async function device(type: "audio" | "camera" | "screen") {
    unlockAudio();
    setBusy(true);
    try {
      await media.current?.toggle(type, refresh);
      refresh();
      setNotice("");
    } catch {
      setNotice("Device unavailable. Check permissions or continue with text.");
    } finally {
      setBusy(false);
    }
  }
  async function action(kind: string, data: object = {}) {
    try {
      await post(kind, data);
      return true;
    } catch (e) {
      setNotice((e as Error).message);
      return false;
    }
  }
  const hand = !!members.find((m) => m.id === s.id)?.hand;
  async function sendChat(value = text) {
    if (!value.trim()) return;
    if (
      await action("chat", {
        text: value,
        lang: p.speaker,
        target: recipient,
      })
    )
      setText("");
  }
  const visible = messages.filter((m) =>
    panel === "Captions" ? m.kind === "caption" : m.kind === "chat",
  ).concat(panel === "Captions" ? live.filter(line => line.kind === "caption_partial") : []);
  async function leave(kind: string) {
    setBusy(true);
    if (await action(kind)) finish();
    setBusy(false);
  }
  return (
    <div className="room">
      <header className="top">
        <div className="topin">
          <Brand />
          <span className="room-brand-label">Meeting room</span>
          <button onClick={() => setModal("Leave meeting")}>
            <PhoneOff size={16} />
            Leave
          </button>
        </div>
      </header>
      <main className="roomwrap">
        <div className="line">
          <div>
            <h1>{s.title}</h1>
            <div className="room-meta">
              <span>
                <Users size={15} />
                {members.length} {members.length === 1 ? "person" : "people"}
              </span>
              <span>Room {s.room}</span>
            </div>
          </div>
          <div className="room-actions">
            <button
              aria-pressed={focusView}
              onClick={() => setFocusView(!focusView)}
            >
              {focusView ? <Minimize2 size={16} /> : <Maximize2 size={16} />}{" "}
              {focusView ? "Exit focus view" : "Focus view"}
            </button>
            <button
              className="primary"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(
                    invitation(s.room),
                  );
                  setNotice("Invite link copied.");
                } catch {
                  setNotice("Meeting code: " + s.room);
                }
              }}
            >
              <Copy size={16} />
              Copy invite link
            </button>
          </div>
        </div>
        {waiting && (
          <p role="status" className="warn">
            Reconnecting to the room…
          </p>
        )}
        {notice && (
          <div role="status" className="warn">
            {notice}
            <button onClick={() => setNotice("")}>Dismiss</button>
          </div>
        )}
        <div className={"roomcols" + (focusView ? " focused" : "")}>
          <section className="meeting-stage" aria-label="Meeting stage">
            <div className="gridvid">
              {members
                .slice()
                .sort(
                  (a, b) => Number(b.id === pinned) - Number(a.id === pinned),
                )
                .map((m) => (
                  <Tile
                    key={m.id}
                    name={m.name}
                    local={m.id === s.id}
                    stream={m.id === s.id ? local : streams[m.id]}
                    frame={frames[m.id]}
                    raised={!!m.hand}
                    pinned={pinned === m.id}
                    pin={() => setPinned(pinned === m.id ? "" : m.id)}
                  />
                ))}
            </div>
            {flags.screen && (
              <div className="relay-option">
                <label>
                  <input
                    type="checkbox"
                    checked={usingRelay}
                    onChange={(e) => setUsingRelay(e.target.checked)}
                  />
                  Share a compatibility view
                </label>
                <small>
                  For people who cannot see the live stream. Vanii temporarily
                  holds the latest screen image and refreshes it every few
                  seconds.
                </small>
              </div>
            )}
            <div className="reaction" role="status">
              {reaction}
            </div>
            {live.map(line => <LiveCaption key={line.sender} line={line} text={captionText(line)} prefs={p} expire={expire} />)}
            {p.listener !== "original" && spoken && (
              <p className="voice-status" role="status">
                {spoken}
              </p>
            )}
            {(p.mode === "Sign" || p.mode === "Mixed") && <>
              <SignPlayback key={p.sign} messages={messages} language={p.sign} />
              <SignInput track={flags.camera ? media.current?.camera || null : null} language={p.signInput}
                send={text => publishLine({ text, language: "en", source: "sign", utterance: crypto.randomUUID(), partial: false })} />
            </>}
            <div className="controls">
              {(
                [
                  {
                    t: "audio",
                    i: flags.audio ? Mic : MicOff,
                    l: flags.audio ? "Mute mic" : "Start mic",
                  },
                  {
                    t: "camera",
                    i: flags.camera ? Video : VideoOff,
                    l: flags.camera ? "Stop camera" : "Start camera",
                  },
                  {
                    t: "screen",
                    i: MonitorUp,
                    l: flags.screen ? "Stop sharing" : "Share screen",
                  },
                ] as const
              ).map(({ t, i: Icon, l }) => (
                <button
                  key={t}
                  disabled={busy}
                  aria-pressed={flags[t]}
                  onClick={() => device(t)}
                >
                  <Icon />
                  {l}
                </button>
              ))}
              <button
                aria-pressed={hand}
                onClick={() => action("hand", { raised: !hand })}
              >
                <Hand />
                {hand ? "Lower hand" : "Raise hand"}
              </button>
              <button onClick={() => setModal("Reactions")}>
                <Smile />
                React
              </button>
              <button onClick={() => setModal("My preferences")}>
                <Languages />
                Languages
              </button>
            </div>
            <div className="actions">
              <span role="status"><Captions size={16} /> {flags.audio ? micStatus : "Mic off · Unmute to share automatic captions"}</span>
              {flags.audio && <label className="mic-level">Mic level <meter aria-label="Microphone input level" min={0} max={10} value={micLevel} /></label>}
              {lastVoice?.language === p.listener && <button onClick={() => {
                unlockAudio();
                cancelSpeech();
                setNotice("");
                void speak(lastVoice.text, lastVoice.language, p.speed).catch(error => setNotice(error.message));
              }}>Replay translation</button>}
              {blockedAudio && <button onClick={async () => {
                unlockAudio();
                setNotice("");
                if (lastVoice?.language === p.listener) {
                  cancelSpeech();
                  void speak(lastVoice.text, lastVoice.language, p.speed).catch(error => setNotice(error.message));
                }
                await meetingAudio()?.resume().catch(() => {});
                roomAudio.current?.refresh();
                setBlockedAudio(speakerBlocked() || meetingAudio()?.state !== "running");
              }}>Enable meeting audio</button>}
              <button onClick={() => setModal("My preferences")}>
                <Languages size={16} /> {listeningLanguages[p.listener]}
                {" · Captions in " + languages[p.captionLanguage]}
              </button>
            </div>
          </section>
          <aside className="side" hidden={focusView}>
            <nav aria-label="Meeting panels">
              {["Chat", "Captions", "People"].map((n) => (
                <button
                  className={panel === n ? "active" : ""}
                  key={n}
                  aria-pressed={panel === n}
                  onClick={() => {
                    followFeed.current = true;
                    setPanel(n);
                  }}
                >
                  {n === "Chat" ? (
                    <MessageSquare size={15} />
                  ) : n === "Captions" ? (
                    <Captions size={15} />
                  ) : (
                    <Users size={15} />
                  )}
                  {n === "People" ? n + " (" + members.length + ")" : n}
                </button>
              ))}
            </nav>
            {panel === "People" ? (
              <div className="people">
                {members.map((m) => (
                  <div key={m.id}>
                    <b>{m.name}</b>
                    <small>
                      {m.id === host ? "Host" : "Participant"}
                      {m.hand ? " · Hand raised" : ""}
                    </small>
                    <button onClick={() => setPinned(pinned === m.id ? "" : m.id)}>
                      {pinned === m.id ? "Unpin" : "Pin video"}
                    </button>
                    {host === s.id && m.id !== s.id && (
                      <>
                        {!!m.hand && (
                          <button
                            onClick={() => action("lower", { target: m.id })}
                          >
                            Lower hand
                          </button>
                        )}
                        <button
                          onClick={() => action("remove", { target: m.id })}
                        >
                          Remove
                        </button>
                      </>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <>
                <div
                  className={
                    "feed " +
                    (p.large ? "big " : "") +
                    (p.contrast ? "contrast" : "")
                  }
                  ref={feed}
                  onScroll={(e) => {
                    const el = e.currentTarget;
                    followFeed.current =
                      el.scrollHeight - el.scrollTop - el.clientHeight < 32;
                  }}
                  role="log"
                >
                  {!visible.length && (
                    <div className="feed-empty">
                      {panel === "Chat" ? (
                        <MessageSquare size={26} />
                      ) : (
                        <TextQuote size={26} />
                      )}
                      <p>
                        {panel === "Chat"
                          ? "Send the first message."
                          : "When someone speaks with their mic on, their captions appear here in " + languages[p.captionLanguage] + "."}
                      </p>
                    </div>
                  )}
                  {visible.map((m) => (
                    <div key={m.id} className={m.kind === "chat" ? (m.sender === s.id ? "chat-line own" : "chat-line") : undefined}>
                      <small>
                        {m.name} ·{" "}
                        {new Date(m.time).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                      {m.kind.startsWith("caption") ? <strong lang={p.captionLanguage}>
                        {captionText(m) === "" ? "Caption translation unavailable" : captionText(m) ?? "Translating…"}
                      </strong> : <strong>{m.translated || m.text}</strong>}
                      {m.kind.startsWith("caption") ? null : m.translated ? (
                        <span>{m.text}</span>
                      ) : (
                        m.lang !== p.listener && (
                          <small>Original · {languages[m.lang]}</small>
                        )
                      )}
                    </div>
                  ))}
                </div>
                {panel === "Chat" && <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void sendChat();
                  }}
                >
                    <label>
                      Recipient
                      <select
                        value={recipient}
                        onChange={(e) => setRecipient(e.target.value)}
                      >
                        <option value="">Everyone</option>
                        {members
                          .filter((m) => m.id !== s.id)
                          .map((m) => (
                            <option key={m.id} value={m.id}>
                              {m.name}
                            </option>
                          ))}
                      </select>
                    </label>
                  <label>
                    Message
                    <textarea
                      maxLength={2000}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder="Write a message…"
                    />
                  </label>
                  <button className="primary" disabled={!text.trim()}>
                    <Send size={16} />
                    Send
                  </button>
                </form>}
              </>
            )}
          </aside>
        </div>
      </main>
      {modal && (
        <Modal title={modal} onClose={() => setModal("")}>
          {modal === "My preferences" && (
            <>
              <Choices p={p} set={setPrefs} />
              <button className="primary full" onClick={() => setModal("")}>
                Done
              </button>
            </>
          )}
          {modal === "Reactions" && (
            <div className="actions">
              {["👍", "👏", "❤️", "🎉", "😄"].map((v) => (
                <button
                  key={v}
                  onClick={() => {
                    void action("reaction", { text: v });
                    setModal("");
                  }}
                >
                  {v}
                </button>
              ))}
            </div>
          )}
          {modal === "Leave meeting" && (
            <>
              <p>
                {host === s.id
                  ? "Leave and pass hosting to the next participant, or end the room for everyone."
                  : "Leave this meeting and view its details."}
              </p>
              <div className="actions">
                <button disabled={busy} onClick={() => leave("leave")}>
                  Leave meeting
                </button>
                {host === s.id && (
                  <button
                    className="danger"
                    disabled={busy}
                    onClick={() => leave("end")}
                  >
                    End for everyone
                  </button>
                )}
              </div>
            </>
          )}
        </Modal>
      )}
    </div>
  );
}
