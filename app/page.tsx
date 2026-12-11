"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  AudioLines,
  CalendarPlus,
  CircleUserRound,
  LogOut,
  CalendarClock,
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
  PanelsTopLeft,
  Video,
  Volume2,
} from "lucide-react";
import { Brand, Modal, Choices, DeviceCheck } from "./ui";
import { SignStudio } from "./signs";
import { Room } from "./room";
import { Account, currentAccount, logOut, SignIn } from "./google-connection";
import { SchedulePanel } from "./schedule";
import { MeetingReport, type FinishedMeeting } from "./report";
import {
  api,
  basePrefs,
  restorePreferences,
  listeningLanguages,
  Prefs,
  Session,
  phrases,
  languages,
  parseCode,
  save,
  readLocal,
  speak,
  unlockAudio,
  prepareBrowserTranslation,
} from "./studio";
type Visit = { room: string; title: string; time: number; duration: number };
export default function Home() {
  const [account, setAccount] = useState<Account | null>(null);
  const [checking, setChecking] = useState(true);
  const [authError, setAuthError] = useState("");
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
  const [modal, setModal] = useState("");
  const [preferences, setPreferences] = useState<Prefs>(basePrefs);
  const [activeSession, setActiveSession] = useState<Session | null>(null);
  const [visits, setVisits] = useState<Visit[]>([]);
  const [title, setTitle] = useState("");
  const [code, setCode] = useState("");
  const [formError, setFormError] = useState("");
  const [busy, setBusy] = useState(false);
  const [creating, setCreating] = useState(false);
  const [today, setToday] = useState("");
  const [tab, setTab] = useState<"Meetings" | "History">("Meetings");
  const [phraseIndex, setPhraseIndex] = useState(0);
  const [reversed, setReversed] = useState(false);
  const [finishedMeeting, setFinishedMeeting] = useState<FinishedMeeting | null>(null);
  useEffect(() => {
    const stored = readLocal<Partial<Prefs>>(prefix + "preferences", {});
    setPreferences(restorePreferences(stored, account.displayName));
    setVisits(readLocal(prefix + "visits", []));
    setToday(
      new Intl.DateTimeFormat(undefined, {
        weekday: "long",
        month: "long",
        day: "numeric",
      }).format(new Date()),
    );
    const invitation = new URLSearchParams(location.search).get("join");
    if (invitation) {
      setCode(parseCode(invitation));
      setModal("Join meeting");
    }
  }, []);
  function savePreferences(next: Prefs) {
    setPreferences(next);
    save(prefix + "preferences", next);
  }
  function open(m: string) {
    setFormError("");
    setModal(m);
  }
  async function enter(e: React.FormEvent) {
    e.preventDefault();
    unlockAudio();
    prepareBrowserTranslation(preferences);
    setBusy(true);
    setFormError("");
    try {
      const session = await api({
        action: modal === "Join meeting" ? "join" : "create",
        room: parseCode(code),
        title,
        name: preferences.name.trim(),
      });
      setActiveSession(session);
      setModal("");
      setFinishedMeeting(null);
      history.replaceState(null, "", "?join=" + session.room);
    } catch (e) {
      setFormError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function finishMeeting(info: FinishedMeeting) {
    setModal("");
    setActiveSession(null);
    setFinishedMeeting(info);
    const updatedVisits = [
      {
        room: info.room,
        title: info.title,
        time: info.time,
        duration: info.duration,
      },
      ...visits,
    ].slice(0, 25);
    setVisits(updatedVisits);
    save(prefix + "visits", updatedVisits);
    history.replaceState(null, "", location.pathname + "#history");
    setTab("History");
  }
  useEffect(() => {
    function syncNavigation() {
      setTab(location.hash === "#history" ? "History" : "Meetings");
      setFinishedMeeting(null);
    }
    syncNavigation();
    window.addEventListener("hashchange", syncNavigation);
    return () => window.removeEventListener("hashchange", syncNavigation);
  }, []);
  const cards = [
    {
      Icon: Languages,
      title: "Language studio",
      desc: "Try a Hindi–English phrase and listen to its translation.",
      action: "Language studio",
      color: "lilac",
      linkLabel: "Explore phrases",
    },
    {
      Icon: Hand,
      title: "Sign language",
      desc: "Watch everyday signs in Indian, American or British Sign Language.",
      action: "Sign language studio",
      color: "mint",
      linkLabel: "Browse signs",
    },
    {
      Icon: Headphones,
      title: "Device check",
      desc: "Preview your camera and check your microphone level.",
      action: "Device check",
      color: "peach",
      linkLabel: "Test devices",
    },
  ];
  if (activeSession) return <Room session={activeSession} prefs={preferences} setPrefs={savePreferences} onDone={finishMeeting} />;
  return (
    <>
      <header className="top">
        <div className="topin">
          <a href="#meetings" aria-label="Vanii home">
            <Brand />
          </a>
          <nav aria-label="Main navigation">
            {(["Meetings", "History"] as const).map((name) => (
              <a key={name} href={name === "Meetings" ? "#meetings" : "#history"}
                aria-current={tab === name ? "page" : undefined}>
                {name === "Meetings" ? <PanelsTopLeft size={16} /> : <History size={16} />}
                {name}
              </a>
            ))}
            <button onClick={() => open("How Vanii works")}><BookOpenText size={16} /> Help</button>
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
      <main className="wrap studio-workspace">
        {tab === "Meetings" ? (
          <>
            <section className="hub-hero" aria-labelledby="studio-title">
              <img className="studio-art" src="./studio-wave.webp" alt="" width="1120" height="747" />
              <div className="hub-hero-copy">
                <p className="hub-date">
                  <CalendarClock size={16} />
                  {today || "Meeting studio"}
                </p>
                <h1 id="studio-title">Your meeting <em>studio.</em></h1>
                <p>Start a conversation now, or make time for one later.</p>
              </div>
              <div className="meeting-actions" role="group" aria-label="Meeting actions">
                <button onClick={() => open("Start a meeting")}>
                  <Video size={23} /><span><strong>Start a meeting</strong><small>Create a room and invite people.</small></span>
                </button>
                <button onClick={() => open("Join meeting")}>
                  <Keyboard size={23} /><span><strong>Join with a code</strong><small>Paste a meeting code or invite link.</small></span>
                </button>
                <button onClick={() => setCreating(true)}>
                  <CalendarPlus size={23} /><span><strong>Schedule a meeting</strong><small>Choose a date and send an invitation.</small></span>
                </button>
              </div>
            </section>
            <div className="dashboard-columns">
              <SchedulePanel
                creating={creating}
                setCreating={setCreating}
                join={(code) => {
                  setCode(code);
                  open("Join meeting");
                }}
              />
              <section className="prefs-box">
                <header className="agenda-heading">
                  <h2>
                    <AudioLines size={20} />
                    My language settings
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
                    <dd>{languages[preferences.speaker]}</dd>
                  </div>
                  <div>
                    <dt>
                      <Headphones size={16} />I listen in
                    </dt>
                    <dd>{listeningLanguages[preferences.listener]}</dd>
                  </div>
                  <div>
                    <dt>
                      <Captions size={16} />
                      Live captions
                    </dt>
                    <dd>{preferences.captions ? languages[preferences.captionLanguage] : "Off"}</dd>
                  </div>
                </dl>
              </section>
            </div>
            <section className="tools">
              <div className="sectitle">
                <div>
                  <h2>Before your meeting</h2>
                </div>
                <span className="sectionline" />
              </div>
              <div className="cards">
                {cards.map(({ Icon, title, desc, action, color, linkLabel }) => (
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
                      {linkLabel} <ArrowUpRight size={15} aria-hidden="true" />
                    </span>
                  </button>
                ))}
              </div>
            </section>
          </>
        ) : (
          <section className="history-cover" aria-labelledby="history-title">
            <img className="studio-art" src="./studio-wave.webp" alt="" width="1120" height="747" />
            <div>
              <h1 id="history-title">Meeting <em>history.</em></h1>
              <p>Revisit the calls you finished on this device.</p>
              <div className="actions">
                <button className="history-join" onClick={() => open("Join meeting")}>
                  <Keyboard size={18} aria-hidden="true" /> Join with a code
                </button>
                <button className="primary" onClick={() => open("Start a meeting")}>
                  <Plus size={17} aria-hidden="true" /> New meeting
                </button>
              </div>
            </div>
          </section>
        )}
        {finishedMeeting && (
          <section className="panel">
            <h2>Meeting finished</h2>
            <p>
              {finishedMeeting.title} · {finishedMeeting.duration} min · {finishedMeeting.people} participant
              {finishedMeeting.people === 1 ? "" : "s"} seen
            </p>
            <MeetingReport info={finishedMeeting} />
            <button onClick={() => setFinishedMeeting(null)}>Dismiss summary</button>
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
                  setVisits([]);
                  save(prefix + "visits", []);
                }}
              >
                Clear history
              </button>
            )}
          </div>
          {visits.length ? (
            <ul className="visit-list">
              {visits.slice(0, tab === "History" ? 25 : 3).map((visit, i) => {
                const ended = new Date(visit.time);
                return (
                  <li key={visit.room + "-" + visit.time + "-" + i}>
                    <div className="date-tile" aria-hidden="true">
                      <small>{ended.toLocaleDateString(undefined, { month: "short" })}</small>
                      <b>{ended.getDate()}</b>
                    </div>
                    <div className="visit-details">
                      <strong>{visit.title}</strong>
                      <small>{ended.toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" })}</small>
                    </div>
                    <span className="visit-duration"><Clock3 size={15} /> {visit.duration} min</span>
                  </li>
                );
              })}
            </ul>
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
            if (!busy) setModal("");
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
                  value={preferences.name}
                  onChange={(e) => savePreferences({ ...preferences, name: e.target.value })}
                  placeholder="Enter your name"
                />
              </label>
              {modal === "Join meeting" ? (
                <label>
                  Meeting code or link
                  <input
                    required
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    placeholder="XXXX-XXXX-XXXX"
                  />
                </label>
              ) : (
                <label>
                  Meeting title
                  <input
                    maxLength={80}
                    value={title}
                    onChange={(e) => setTitle(e.target.value)}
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
                    {languages[preferences.speaker]} · {listeningLanguages[preferences.listener]}
                  </small>
                </summary>
                <Choices p={preferences} set={savePreferences} />
              </details>
              <p className="note">
                Turning on your mic shares your voice and starts automatic captions. Speech is recognized on your device. Language models may download on first use.
              </p>
              {formError && (
                <p role="alert" className="error">
                  {formError}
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
                  value={preferences.name}
                  onChange={(e) => savePreferences({ ...preferences, name: e.target.value })}
                />
              </label>
              <Choices p={preferences} set={savePreferences} />
              <button className="primary full" onClick={() => setModal("")}>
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
                  setBusy(true);
                  try {
                    await onLogout();
                  } catch {
                    setFormError("Could not log out. Please try again.");
                    setBusy(false);
                  }
                }}
              >
                <LogOut size={17} />
                {busy ? "Logging out…" : "Log out"}
              </button>
              {formError && <p role="alert">{formError}</p>}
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
                <select value={phraseIndex} onChange={(e) => setPhraseIndex(+e.target.value)}>
                  {phrases.map((p, i) => (
                    <option key={i} value={i}>
                      {p[reversed ? 1 : 0]}
                    </option>
                  ))}
                </select>
              </label>
              <div className="phrasebox">
                <small>{reversed ? "ENGLISH" : "HINDI"}</small>
                <h2>{phrases[phraseIndex][reversed ? 0 : 1]}</h2>
              </div>
              <div className="actions">
                <button onClick={() => setReversed(!reversed)}>
                  <Languages size={17} />
                  Swap languages
                </button>
                <button
                  onClick={() => {
                    unlockAudio();
                    setFormError("");
                    void speak(
                      phrases[phraseIndex][reversed ? 0 : 1],
                      reversed ? "en" : "hi",
                      preferences.speed,
                    ).catch((e) => setFormError(e.message));
                  }}
                >
                  <Volume2 size={17} />
                  Listen
                </button>
                {formError && <small role="alert">{formError}</small>}
              </div>
            </>
          )}
          {modal === "Sign language studio" && <SignStudio preferred={preferences.sign} />}
          {modal === "How Vanii works" && (
            <>
              <h3>Start or join a room</h3>
              <p>
                Choose a display name and create a room, or paste a meeting
                link. Anyone with the room code can sign in with Google and
                join.
              </p>
              <h3>Set your languages</h3>
              <p>
                Choose a speaking language, a listening language and a caption language.
                Turn on your mic to share speech. Captions and translated voice start automatically.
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
                require your action. Speech recognition runs on your device. Vanii does not record audio or video.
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
