"use client";
import { useEffect, useRef, useState } from "react";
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
import { Brand, Choices, Modal } from "./ui";
import {
  api,
  languages,
  Member,
  Message,
  Prefs,
  Session,
  phrases,
  signFor,
  speak,
  unlockAudio,
  cancelSpeech,
  translate,
} from "./studio";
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
  muted,
}: {
  name: string;
  stream?: MediaStream | null;
  local?: boolean;
  frame?: string;
  raised: boolean;
  pinned: boolean;
  pin: () => void;
  muted: boolean;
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
      <video autoPlay playsInline muted={local || muted} ref={video} />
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
    p.mode === "Sign" ? "People" : p.mode === "Mixed" ? "Captions" : "Chat",
  );
  const [modal, setModal] = useState("");
  const [notice, setNotice] = useState("");
  const [reaction, setReaction] = useState("");
  const [spoken, setSpoken] = useState("");
  const [recognizing, setRecognizing] = useState(false);
  const [caption, setCaption] = useState<Message | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [recipient, setRecipient] = useState("");
  const [focusView, setFocusView] = useState(false);
  const media = useRef<MeetingMedia | null>(null),
    pref = useRef(p),
    started = useRef(Date.now()),
    seen = useRef(new Set([s.id])),
    finished = useRef(false),
    rec = useRef<any>(null),
    restart = useRef<ReturnType<typeof setTimeout> | undefined>(undefined),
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
      records: shared.current.filter((x) => x.exportable),
    });
  }
  useEffect(() => {
    let alive = true,
      timeout: ReturnType<typeof setTimeout>,
      cursor = s.cursor,
      screenSince = 0;
    const rtc = new MeetingMedia(
      s.id,
      (to, data) => post("signal", { target: to, data }),
      (id, stream) => {
        if (alive) setStreams((prev) => ({ ...prev, [id]: stream }));
      },
      (msg) => {
        if (alive) setNotice(msg);
      },
    );
    media.current = rtc;
    let deliveries = Promise.resolve();
    async function poll() {
      try {
        const data = await post("poll", { cursor, screenSince });
        if (!alive) return;
        setWaiting(false);
        setMembers(data.members);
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
        for (const m of data.members) {
          seen.current.add(m.id);
          if (m.id !== s.id && s.id > m.id && !rtc.peers.has(m.id)) {
            try {
              await rtc.peer(m.id, true);
            } catch {
              setNotice("Video connection unavailable. You can still use chat.");
            }
          }
        }
        for (const e of data.events) {
          if (!alive) return;
          const body = JSON.parse(e.body);
          cursor = e.id;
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
          const translation = translate(body.text, body.lang, q.listener);
          deliveries = deliveries
            .then(async () => {
              const translated = await translation;
              if (!alive) return;
              const item = {
                id: e.id,
                kind: e.kind,
                name: e.name,
                sender: e.sender,
                text: body.text,
                lang: body.lang,
                translated,
                time: e.created,
                exportable: body.exportable === true,
              };
              if (item.exportable) shared.current.push(item);
              setMessages((prev) => [...prev.slice(-299), item]);
              if (e.kind !== "caption") return;
              setCaption(item);
              if (
                e.sender === s.id ||
                !pref.current.voice ||
                q.listener !== pref.current.listener
              )
                return;
              if (!translated && body.lang !== q.listener) {
                setNotice(
                  "No translation from " +
                    (languages[body.lang] || body.lang) +
                    " to " +
                    languages[q.listener] +
                    ". Open Languages to enable this pair or switch to original audio.",
                );
                return;
              }
              void speak(
                translated || body.text,
                q.listener,
                pref.current.speed,
              )
                .then(() => {
                  if (
                    alive &&
                    pref.current.voice &&
                    q.listener === pref.current.listener
                  )
                    setSpoken(e.name + " · Played in " + languages[q.listener]);
                })
                .catch((e) => {
                  if (alive) setNotice(e.message);
                });
            })
            .catch(() => {
              if (alive) setNotice("A caption could not be processed.");
            });
        }
      } catch (e) {
        if (!alive) return;
        if ((e as any).status === 410) {
          finish();
          return;
        }
        setWaiting(true);
      }
      if (alive) timeout = setTimeout(poll, 1250);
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
      stopRecognition();
      cancelSpeech();
    };
  }, [s.id]);
  useEffect(() => {
    if (feed.current && followFeed.current)
      feed.current.scrollTop = feed.current.scrollHeight;
  }, [messages.length, panel]);
  useEffect(() => {
    stopRecognition();
  }, [p.speaker]);
  useEffect(() => {
    cancelSpeech();
    setSpoken("");
  }, [p.listener, p.voice]);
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
    if (!r.audio) stopRecognition();
  };
  async function device(type: "audio" | "camera" | "screen") {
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
  function stopRecognition() {
    clearTimeout(restart.current);
    const previous = rec.current;
    rec.current = null;
    if (previous) {
      previous.onend = null;
      previous.onerror = null;
      previous.onresult = null;
      previous.abort();
    }
    setRecognizing(false);
  }
  async function recognition() {
    if (rec.current) {
      stopRecognition();
      return;
    }
    const Speech =
      (window as any).SpeechRecognition ||
      (window as any).webkitSpeechRecognition;
    if (!Speech) {
      setModal("");
      setNotice(
        "Speech captions are unavailable in this browser. Send a typed caption below.",
      );
      return;
    }
    if (!media.current?.audio) {
      try {
        await media.current?.toggle("audio", refresh);
        refresh();
      } catch {
        setNotice("Microphone access is required for speech captions.");
        setModal("");
        return;
      }
    }
    if (!media.current?.audio) return;
    const r = new Speech();
    r.lang = p.speaker;
    r.continuous = true;
    r.interimResults = false;
    r.onresult = (e: any) => {
      for (let i = e.resultIndex; i < e.results.length; i++)
        if (e.results[i].isFinal)
          void action("caption", {
            text: e.results[i][0].transcript,
            lang: r.lang,
          });
    };
    r.onend = () => {
      if (rec.current !== r || !media.current?.audio) return;
      restart.current = setTimeout(() => {
        if (rec.current !== r) return;
        try {
          r.start();
        } catch {
          stopRecognition();
          setNotice("Speech captions paused. Start them again to continue.");
        }
      }, 350);
    };
    r.onerror = (event: { error: string }) => {
      if (event.error === "no-speech") return;
      stopRecognition();
      setNotice(
        "Speech recognition stopped (" +
          event.error +
          "). Check your microphone or send a typed caption.",
      );
    };
    try {
      r.start();
      rec.current = r;
      setRecognizing(true);
      setModal("");
    } catch {
      setNotice("Speech recognition could not start.");
    }
  }
  const hand = !!members.find((m) => m.id === s.id)?.hand;
  async function send(kind: string, value = text) {
    if (!value.trim()) return;
    if (
      await action(kind, {
        text: value,
        lang: p.speaker,
        target: kind === "chat" ? recipient : "",
      })
    )
      setText("");
  }
  const visible = messages.filter((m) =>
    panel === "Captions" ? m.kind === "caption" : m.kind === "chat",
  );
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
          <section>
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
                    muted={!p.original}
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
            {p.captions && caption && (
              <div
                className={
                  "caption " +
                  (p.large ? "big " : "") +
                  (p.contrast ? "contrast" : "")
                }
                aria-live="polite"
              >
                <small>
                  {caption.name} · {languages[caption.lang]}
                  {caption.translated ? " → " + languages[p.listener] : ""}
                </small>
                <strong>{caption.translated || caption.text}</strong>
                {caption.translated && <span>{caption.text}</span>}
              </div>
            )}
            {p.voice && spoken && (
              <p className="voice-status" role="status">
                {spoken}
              </p>
            )}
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
              <button
                onClick={() =>
                  recognizing ? recognition() : setModal("Share speech captions")
                }
              >
                <Captions size={17} />
                {recognizing ? "Stop speech captions" : "Share speech captions"}
              </button>
              <button
                aria-pressed={p.voice}
                onClick={() => {
                  unlockAudio();
                  cancelSpeech();
                  setPrefs({ ...p, voice: !p.voice, original: p.voice });
                  setNotice(
                    p.voice
                      ? "Original audio enabled."
                      : "Listening in " +
                          languages[p.listener] +
                          ". Other speakers must share speech captions.",
                  );
                }}
              >
                <Languages size={17} />
                {p.voice
                  ? "Hear original audio"
                  : "Hear " + languages[p.listener]}
              </button>
              <button onClick={() => setModal("Quick phrases")}>Quick phrases</button>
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
                          : "Spoken and typed captions appear here."}
                      </p>
                    </div>
                  )}
                  {visible.map((m) => (
                    <div key={m.id}>
                      <small>
                        {m.name} ·{" "}
                        {new Date(m.time).toLocaleTimeString([], {
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </small>
                      <strong>{m.translated || m.text}</strong>
                      {m.translated ? (
                        <span>{m.text}</span>
                      ) : (
                        m.lang !== p.listener && (
                          <small>Original · {languages[m.lang]}</small>
                        )
                      )}
                      {p.sign === "ISL" && signFor(m.text) && (
                        <a
                          href={
                            "https://usesignify.org/signs/" + signFor(m.text)
                          }
                          target="_blank"
                          rel="noreferrer"
                        >
                          View ISL sign
                        </a>
                      )}
                    </div>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    void send(panel === "Chat" ? "chat" : "caption");
                  }}
                >
                  {panel === "Chat" && (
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
                  )}
                  <label>
                    {panel === "Chat" ? "Message" : "Typed caption"}
                    <textarea
                      maxLength={2000}
                      value={text}
                      onChange={(e) => setText(e.target.value)}
                      placeholder={
                        panel === "Chat"
                          ? "Write a message…"
                          : "Type what was said or signed…"
                      }
                    />
                  </label>
                  <button className="primary" disabled={!text.trim()}>
                    <Send size={16} />
                    Send
                  </button>
                </form>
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
          {modal === "Share speech captions" && (
            <>
              <p>
                Your browser may send microphone audio to its speech service.
                Final captions in {languages[p.speaker]} will be shared with
                everyone in this room. Each listener can hear them in their
                preferred language when translation is available.
              </p>
              <button className="primary" onClick={recognition}>
                Start captioning my speech
              </button>
              {!flags.audio && (
                <p>Starting captions will also turn on your microphone.</p>
              )}
            </>
          )}
          {modal === "Quick phrases" && (
            <>
              <p>
                Send a common phrase as a caption. Available in Hindi and
                English.
              </p>
              <div className="signlist">
                {phrases.map((v) => (
                  <button
                    key={v[0]}
                    onClick={async () => {
                      if (
                        await action("caption", {
                          text: v[p.speaker === "hi" ? 1 : 0],
                          lang: p.speaker === "hi" ? "hi" : "en",
                        })
                      )
                        setModal("");
                    }}
                  >
                    {v[0]}
                    <small>{v[1]}</small>
                  </button>
                ))}
              </div>
            </>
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
