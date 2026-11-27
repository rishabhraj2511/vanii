"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AudioLines,
  CalendarPlus,
  CircleUserRound,
  LogOut,
  CalendarClock,
  ChevronRight,
  Captions,
  Clock3,
  Hand,
  Headphones,
  History,
  Keyboard,
  Languages,
  Mic,
  Plus,
  SlidersHorizontal,
  VideoOff,
  MicOff,
  BookOpenText,
  LayoutGrid,
  PanelsTopLeft,
  Video,
  Volume2,
} from "lucide-react";
import { Brand, Modal, Choices, DeviceCheck } from "./ui";
import { Room } from "./room";
import { Account, currentAccount, logOut, SignIn } from "./google-connection";
import { SchedulePanel } from "./schedule";
import { MeetingReport } from "./report";
import {
  api,
  basePrefs,
  Prefs,
  Session,
  phrases,
  languages,
  parseCode,
  save,
  readLocal,
  speak,
  unlockAudio,
} from "./studio";
type Visit = { room: string; title: string; time: number; duration: number };
export default function Home() {
  const [account, setAccount] = useState<Account | null>(null),
    [checking, setChecking] = useState(true),
    [authError, setAuthError] = useState("");
  const request = useRef(0);
  const refresh = useCallback(async () => {
    const id = ++request.current;
    try {
      const user = await currentAccount();
      if (request.current === id) {
        setAccount(user);
        setAuthError("");
      }
    } catch {
      if (request.current === id)
        setAuthError("Your session could not be checked. Please try again.");
    } finally {
      if (request.current === id) setChecking(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    function changed(e: StorageEvent) {
      if (e.key === "vanii.account.changed") void refresh();
    }
    window.addEventListener("focus", refresh);
    window.addEventListener("storage", changed);
    window.addEventListener("vanii:auth-required", refresh);
    return () => {
      request.current++;
      window.removeEventListener("focus", refresh);
      window.removeEventListener("storage", changed);
      window.removeEventListener("vanii:auth-required", refresh);
    };
  }, [refresh]);
  const changed = useCallback((user: Account | null) => {
    request.current++;
    setAuthError("");
    setChecking(false);
    setAccount(user);
    try {
      localStorage.setItem("vanii.account.changed", crypto.randomUUID());
    } catch {}
  }, []);
  if (!account)
    return (
      <SignIn
        onSuccess={changed}
        checking={checking}
        error={authError}
        retry={refresh}
      />
    );
  return (
    <Workspace
      key={account.accountId}
      account={account}
      onLogout={async () => {
        await logOut();
        changed(null);
      }}
    />
  );
}
function Workspace({
  account,
  onLogout,
}: {
  account: Account;
  onLogout: () => Promise<void>;
}) {
  const prefix = account.accountId + ".";
  const [modal, M] = useState(""),
    [p, P] = useState<Prefs>(basePrefs),
    [s, S] = useState<Session | null>(null),
    [visits, V] = useState<Visit[]>([]),
    [title, T] = useState(""),
    [code, C] = useState(""),
    [err, E] = useState(""),
    [busy, B] = useState(false),
    [creating, setCreating] = useState(false),
    [today, setToday] = useState(""),
    [tab, A] = useState("Studio"),
    [phrase, F] = useState(0),
    [reverse, R] = useState(false),
    [end, D] = useState<any>(null);
  useEffect(() => {
    const stored = readLocal<Partial<Prefs>>(prefix + "preferences", {});
    P({ ...basePrefs, ...stored, name: stored.name || account.displayName });
    V(readLocal(prefix + "visits", []));
    setToday(
      new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
      }).format(new Date()),
    );
    const j = new URLSearchParams(location.search).get("join");
    if (j) {
      C(parseCode(j));
      M("Join meeting");
    }
  }, []);
  function prefs(q: Prefs) {
    P(q);
    save(prefix + "preferences", q);
  }
  function open(m: string) {
    E("");
    M(m);
  }
  async function enter(e: React.FormEvent) {
    e.preventDefault();
    if (p.voice) unlockAudio();
    B(true);
    E("");
    try {
      const session = await api({
        action: modal === "Join meeting" ? "join" : "create",
        room: parseCode(code),
        title,
        name: p.name.trim(),
      });
      S(session);
      M("");
      D(null);
      history.replaceState(null, "", "?join=" + session.room);
    } catch (e) {
      E((e as Error).message);
    } finally {
      B(false);
    }
  }
  function done(info: any) {
    M("");
    S(null);
    D(info);
    const v = [
      {
        room: info.room,
        title: info.title,
        time: info.time,
        duration: info.duration,
      },
      ...visits,
    ].slice(0, 25);
    V(v);
    save(prefix + "visits", v);
    history.replaceState(null, "", location.pathname);
    A("Workspace");
  }
  const nav = (name: string) => {
    if (name === "Guide") open("How Vanii works");
    else {
      A(name);
      D(null);
    }
  };
  const cards = [
    {
      Icon: Languages,
      title: "Language studio",
      desc: "Try a Hindi–English phrase and listen to its translation.",
      action: "Language studio",
      color: "lilac",
    },
    {
      Icon: Hand,
      title: "Sign language",
      desc: "Explore everyday phrases in Indian Sign Language.",
      action: "Sign language studio",
      color: "mint",
    },
    {
      Icon: Headphones,
      title: "Device check",
      desc: "Preview your camera and check your microphone level.",
      action: "Device check",
      color: "peach",
    },
  ];
  if (s) return <Room session={s} prefs={p} setPrefs={prefs} onDone={done} />;
  return (
    <>
      <header className="top">
        <div className="topin">
          <a href="/" aria-label="Vanii home">
            <Brand />
          </a>
          <nav aria-label="Main navigation">
            {["Studio", "Workspace", "Guide"].map((n) => (
              <button
                aria-current={tab === n ? "page" : undefined}
                className={tab === n ? "current" : ""}
                key={n}
                onClick={() => nav(n)}
              >
                {n === "Studio" ? (
                  <PanelsTopLeft size={16} />
                ) : n === "Workspace" ? (
                  <LayoutGrid size={16} />
                ) : (
                  <BookOpenText size={16} />
                )}{" "}
                {n === "Studio"
                  ? "Meetings"
                  : n === "Workspace"
                    ? "History"
                    : "Help"}
              </button>
            ))}
          </nav>
          <div className="header-account">
            <button
              aria-label="My preferences"
              className="prefs-icon"
              onClick={() => open("My preferences")}
            >
              <SlidersHorizontal size={18} />
            </button>
            <button className="account-button" onClick={() => open("Account")}>
              <CircleUserRound size={17} />
              Account
            </button>
          </div>
        </div>
      </header>
      <main className="wrap">
        {tab === "Studio" ? (
          <>
            <section className="hub-hero">
              <div className="hub-hero-copy">
                <p className="hub-date">
                  <CalendarClock size={16} />
                  {today || "Meeting studio"}
                </p>
                <h1>Your meeting workspace.</h1>
                <p>
                  Start a conversation now or put your next meeting on the
                  calendar.
                </p>
                <div className="hub-ctas">
                  <button
                    className="new-room"
                    onClick={() => open("Start a meeting")}
                  >
                    <Video size={18} />
                    Start a meeting
                  </button>
                  <button onClick={() => open("Join meeting")}>
                    <Keyboard size={18} />
                    Join with a code
                  </button>
                  <button onClick={() => setCreating(true)}>
                    <CalendarPlus size={18} />
                    Schedule meeting
                  </button>
                </div>
              </div>
            </section>
            <div className="dashboard-columns">
              <SchedulePanel
                creating={creating}
                setCreating={setCreating}
                join={(code) => {
                  C(code);
                  open("Join meeting");
                }}
              />
              <section className="prefs-box">
                <header className="agenda-heading">
                  <h2>
                    <AudioLines size={20} />
                    My communication
                  </h2>
                  <button
                    className="text-action"
                    onClick={() => open("My preferences")}
                  >
                    Edit
                  </button>
                </header>
                <dl>
                  <div>
                    <dt>
                      <Mic size={16} />I speak
                    </dt>
                    <dd>{languages[p.speaker]}</dd>
                  </div>
                  <div>
                    <dt>
                      <Headphones size={16} />I listen in
                    </dt>
                    <dd>{languages[p.listener]}</dd>
                  </div>
                  <div>
                    <dt>
                      <Captions size={16} />
                      Live captions
                    </dt>
                    <dd>{p.captions ? "On" : "Off"}</dd>
                  </div>
                </dl>
              </section>
            </div>
            <section className="tools">
              <div className="sectitle">
                <div>
                  <h2>Meeting tools</h2>
                </div>
                <span className="sectionline" />
              </div>
              <div className="cards">
                {cards.map(({ Icon, title, desc, action, color }) => (
                  <button
                    key={title}
                    className={"tool " + color}
                    onClick={() => open(action)}
                  >
                    <span className="toolicon">
                      <Icon />
                    </span>
                    <span className="tooltext">
                      <strong>{title}</strong>
                      <small>{desc}</small>
                    </span>
                    <span className="tool-action">
                      {color === "lilac"
                        ? "Explore phrases"
                        : color === "mint"
                          ? "Browse signs"
                          : "Test devices"}
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : (
          <section className="workspace">
            <span className="eyebrow">
              <i /> PERSONAL WORKSPACE
            </span>
            <h1>Meeting history</h1>
            <p className="workspace-desc">
              Review the meetings you have finished on this device.
            </p>
            <div className="actions">
              <button
                className="primary"
                onClick={() => open("Start a meeting")}
              >
                <Plus size={18} />
                New meeting
              </button>
              <button onClick={() => open("Join meeting")}>
                Join with a code
              </button>
            </div>
          </section>
        )}
        {end && (
          <section className="panel">
            <h2>Meeting finished</h2>
            <p>
              {end.title} · {end.duration} min · {end.people} participant
              {end.people === 1 ? "" : "s"} seen
            </p>
            <MeetingReport info={end} />
            <button onClick={() => D(null)}>Dismiss summary</button>
          </section>
        )}
        <section className="history">
          <div className="line">
            <h2>
              <History size={20} />
              Recent meetings
            </h2>
            {visits.length > 0 && (
              <button
                className="link"
                onClick={() => {
                  V([]);
                  save(prefix + "visits", []);
                }}
              >
                Clear history
              </button>
            )}
          </div>
          {visits.length ? (
            visits.slice(0, tab === "Workspace" ? 25 : 3).map((v, i) => (
              <div className="visit" key={i}>
                <Clock3 />
                <strong>{v.title}</strong>
                <span>
                  {new Date(v.time).toLocaleDateString()} · {v.duration} min
                </span>
              </div>
            ))
          ) : (
            <div className="empty">
              <span>
                <CalendarClock size={23} />
              </span>
              <div>
                <strong>No recent meetings yet</strong>
                <small>
                  Your completed meetings will appear here on this device.
                </small>
              </div>
            </div>
          )}
        </section>
      </main>
      <footer>
        <span>Vanii · Meeting studio</span>
        <button
          className="link"
          onClick={() => open("Privacy and accessibility")}
        >
          Privacy & accessibility
        </button>
      </footer>
      {modal && (
        <Modal
          title={modal}
          onClose={() => {
            if (!busy) M("");
          }}
        >
          {["Start a meeting", "Join meeting"].includes(modal) && (
            <form onSubmit={enter}>
              <p>
                {modal === "Join meeting"
                  ? "Enter your name and the meeting code or invite link."
                  : "Choose a name and title for your room."}
              </p>
              <label>
                Your display name
                <input
                  autoComplete="nickname"
                  required
                  maxLength={45}
                  value={p.name}
                  onChange={(e) => prefs({ ...p, name: e.target.value })}
                  placeholder="Enter your name"
                />
              </label>
              {modal === "Join meeting" ? (
                <label>
                  Meeting code or link
                  <input
                    required
                    value={code}
                    onChange={(e) => C(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX"
                  />
                </label>
              ) : (
                <label>
                  Meeting title
                  <input
                    maxLength={80}
                    value={title}
                    onChange={(e) => T(e.target.value)}
                    placeholder="Instant meeting"
                  />
                </label>
              )}
              <div className="device-state">
                <span>
                  <MicOff size={15} />
                  Mic off
                </span>
                <span>
                  <VideoOff size={15} />
                  Camera off
                </span>
              </div>
              <details className="setup-details">
                <summary>
                  <span>Language & accessibility</span>
                  <small>
                    {languages[p.speaker]} · {languages[p.listener]}
                  </small>
                </summary>
                <Choices p={p} set={prefs} />
              </details>
              <p className="note">
                Room members can read shared messages and captions. Text expires
                with the room. Optional compatibility sharing temporarily relays
                your latest screen image.
              </p>
              {err && (
                <p role="alert" className="error">
                  {err}
                </p>
              )}
              <button disabled={busy} className="primary full">
                <Video size={18} />
                {busy
                  ? "Opening room…"
                  : modal === "Join meeting"
                    ? "Join meeting"
                    : "Create room"}
              </button>
            </form>
          )}
          {modal === "My preferences" && (
            <>
              <p>Signed in as {account.email}.</p>
              <p>Your choices are saved on this device.</p>
              <label>
                Display name
                <input
                  maxLength={45}
                  value={p.name}
                  onChange={(e) => prefs({ ...p, name: e.target.value })}
                />
              </label>
              <Choices p={p} set={prefs} />
              <button className="primary full" onClick={() => M("")}>
                Done
              </button>
            </>
          )}
          {modal === "Account" && (
            <div className="account-panel">
              <h3>{account.displayName}</h3>
              <p>{account.email}</p>
              <button
                disabled={busy}
                onClick={async () => {
                  B(true);
                  try {
                    await onLogout();
                  } catch {
                    E("Could not log out. Please try again.");
                    B(false);
                  }
                }}
              >
                <LogOut size={17} />
                {busy ? "Logging out…" : "Log out"}
              </button>
              {err && <p role="alert">{err}</p>}
            </div>
          )}
          {modal === "Device check" && <DeviceCheck />}
          {modal === "Language studio" && (
            <>
              <p>
                Try a Hindi–English quick phrase. These phrases work even
                without a browser translation model.
              </p>
              <label>
                Phrase
                <select value={phrase} onChange={(e) => F(+e.target.value)}>
                  {phrases.map((p, i) => (
                    <option key={i} value={i}>
                      {p[reverse ? 1 : 0]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="phrasebox">
                <small>{reverse ? "ENGLISH" : "HINDI"}</small>
                <h2>{phrases[phrase][reverse ? 0 : 1]}</h2>
              </div>
              <div className="actions">
                <button onClick={() => R(!reverse)}>
                  <Languages size={17} />
                  Swap languages
                </button>
                <button
                  onClick={() => {
                    unlockAudio();
                    E("");
                    void speak(
                      phrases[phrase][reverse ? 0 : 1],
                      reverse ? "en" : "hi",
                      p.speed,
                    ).catch((e) => E(e.message));
                  }}
                >
                  <Volume2 size={17} />
                  Listen
                </button>
                {err && <small role="alert">{err}</small>}
              </div>
            </>
          )}
          {modal === "Sign language studio" && (
            <>
              <p>
                Explore Indian Sign Language with dictionary videos. Open a
                phrase to watch its sign.
              </p>
              <div className="signlist">
                {phrases
                  .filter((v) => v[2])
                  .map((v) => (
                    <a
                      key={v[2]}
                      href={"https://usesignify.org/signs/" + v[2]}
                      target="_blank"
                      rel="noreferrer"
                    >
                      <Hand size={17} />
                      {v[0]} <small>{v[1]}</small>
                      <ChevronRight size={15} />
                    </a>
                  ))}
              </div>
            </>
          )}
          {modal === "How Vanii works" && (
            <>
              <p className="guide-tagline">
                Every language. Every voice. Every sign.
              </p>
              <h3>Start or join a room</h3>
              <p>
                Choose a display name and create a room, or paste a meeting
                link. Anyone with the room code can sign in with Google and
                join.
              </p>
              <h3>Set your languages</h3>
              <p>
                Choose how you speak and listen independently. Enable device
                translation for a supported pair, or use built-in Hindi–English
                quick phrases.
              </p>
              <h3>Speak, type or sign</h3>
              <p>
                Turn on your camera to sign, pin an interpreter, share captions,
                or send a phrase in chat. Change your preferences at any time.
              </p>
            </>
          )}
          {modal === "Privacy and accessibility" && (
            <>
              <h3>You control your devices</h3>
              <p>
                Camera, screen sharing, microphone and speech recognition
                require your action. Your browser may use its own speech service
                for captions. Vanii does not record audio or video.
              </p>
              <h3>Room text and history</h3>
              <p>
                Room messages and connection details are used to run the
                meeting. Ending the room deletes them. Rooms expire after 12
                hours and expired data is cleared when another room is created
                or joined. Only meeting titles, dates and durations appear in
                device history.
              </p>
              <h3>Choose your communication mode</h3>
              <p>
                Use keyboard-accessible controls, larger captions, original
                audio, translated playback, quick phrases or a pinned signer.
              </p>
            </>
          )}
        </Modal>
      )}
    </>
  );
}
