"use client";
import { useEffect, useState, useCallback, useRef } from "react";
import {
  CalendarDays,
  CalendarPlus,
  Clock3,
  Copy,
  Download,
  Pencil,
  X,
  Video,
  CalendarClock,
} from "lucide-react";
import { api } from "./studio";
import {
  Booking,
  calendarFile,
  invitation,
  localInput,
  guestCalendarKey,
} from "./schedule-data";
import { Modal } from "./ui";

const when = (ms: number) =>
  new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(ms);
export function SchedulePanel({
  creating,
  setCreating,
  join,
}: {
  creating: boolean;
  setCreating: (v: boolean) => void;
  join: (code: string) => void;
}) {
  const [bookings, setBookings] = useState<Booking[]>([]),
    [loading, setLoading] = useState(true),
    [editing, setEditing] = useState<Booking | null>(null),
    [cancel, setCancel] = useState<Booking | null>(null),
    [saved, setSaved] = useState<Booking | null>(null),
    [error, setError] = useState(""),
    [feedback, setFeedback] = useState(""),
    [loadError, setLoadError] = useState(""),
    [busy, setBusy] = useState(false);
  const request = useRef(""),
    writing = useRef(false),
    zone = Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  const refresh = useCallback(async () => {
    setLoadError("");
    try {
      setBookings(
        (await api({ action: "agenda", guestKey: guestCalendarKey() }))
          .bookings,
      );
    } catch (e) {
      setLoadError((e as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);
  useEffect(() => {
    void refresh();
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [refresh]);
  useEffect(() => {
    if (!creating && !editing) return;
    setError("");
    request.current = crypto.randomUUID();
  }, [creating, editing]);
  const close = () => {
    if (writing.current) return;
    setEditing(null);
    setCreating(false);
    setCancel(null);
    setSaved(null);
    setError("");
  };
  async function saveMeeting(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (writing.current) return;
    writing.current = true;
    setBusy(true);
    setError("");
    try {
      const form = new FormData(e.currentTarget as HTMLFormElement);
      const selected = String(form.get("starts")),
        title = String(form.get("title")).trim(),
        duration = Number(form.get("duration"));
      const ms = new Date(selected).valueOf();
      if (!Number.isFinite(ms) || ms <= Date.now())
        throw Error("Choose a date and time in the future.");
      if (localInput(new Date(ms)) !== selected)
        throw Error("This local time does not exist. Choose another time.");
      const data = await api({
        action: editing ? "reschedule" : "schedule",
        room: editing?.code,
        guestKey: guestCalendarKey(),
        requestKey: request.current,
        title,
        starts: ms,
        duration,
        zone,
      });
      setSaved({
        code: data.code,
        title: title.trim(),
        starts: ms,
        duration,
        zone,
        active: 0,
      });
      setCreating(false);
      setEditing(null);
      setFeedback("");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  async function copy(code: string) {
    try {
      await navigator.clipboard.writeText(invitation(code));
      setFeedback("Meeting link copied.");
    } catch {
      setFeedback(invitation(code));
    }
  }
  async function cancelMeeting() {
    if (!cancel || writing.current) return;
    writing.current = true;
    setBusy(true);
    try {
      await api({
        action: "cancel",
        room: cancel.code,
        guestKey: guestCalendarKey(),
      });
      setCancel(null);
      setFeedback("Meeting cancelled.");
      await refresh();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="agenda-box">
      <header className="agenda-heading">
        <h2>
          <CalendarClock size={21} />
          Upcoming meetings
        </h2>
        <button
          className="text-action"
          onClick={() => {
            setSaved(null);
            setCreating(true);
          }}
        >
          <CalendarPlus size={16} />
          Schedule
        </button>
      </header>
      {loadError ? (
        <p className="agenda-message" role="alert">
          {loadError} <button onClick={refresh}>Retry</button>
        </p>
      ) : loading ? (
        <p className="agenda-message">Loading your schedule…</p>
      ) : bookings.length === 0 ? (
        <div className="agenda-empty">
          <div className="calendar-symbol">
            <CalendarDays size={30} />
          </div>
          <div>
            <strong>Your calendar is clear</strong>
            <p>Schedule a meeting to reserve a room and get an invite link.</p>
          </div>
        </div>
      ) : (
        <ul className="agenda-list">
          {bookings.map((b) => (
            <li key={b.code}>
              <div className="date-tile">
                <small>
                  {new Date(b.starts).toLocaleDateString(undefined, {
                    month: "short",
                  })}
                </small>
                <b>{new Date(b.starts).getDate()}</b>
              </div>
              <div className="event-detail">
                <strong>{b.title}</strong>
                <small>
                  {when(b.starts)} · {b.duration} min
                  {b.active ? " · In progress" : ""}
                </small>
                <div className="event-tools">
                  <button onClick={() => copy(b.code)}>
                    <Copy size={14} />
                    Link
                  </button>
                  <button onClick={() => calendarFile(b)}>
                    <Download size={14} />
                    Calendar
                  </button>
                  {!b.active && (
                    <>
                      <button onClick={() => setEditing(b)}>
                        <Pencil size={14} />
                        Edit
                      </button>
                      <button
                        onClick={() => {
                          setError("");
                          setCancel(b);
                        }}
                      >
                        <X size={14} />
                        Cancel
                      </button>
                    </>
                  )}
                </div>
              </div>
              <button className="event-start" onClick={() => join(b.code)}>
                <Video size={15} />
                {b.active ? "Join" : "Start"}
              </button>
            </li>
          ))}
        </ul>
      )}
      {!!feedback && !saved && (
        <p className="agenda-message" role="status">
          {feedback}
        </p>
      )}
      {(creating || editing) && (
        <Modal
          title={editing ? "Edit scheduled meeting" : "Schedule a meeting"}
          onClose={close}
        >
          <form key={editing?.code || "new"} onSubmit={saveMeeting}>
            <label>
              Meeting title
              <input
                autoFocus
                required
                maxLength={80}
                name="title"
                defaultValue={editing?.title || ""}
                placeholder="e.g. Project review"
              />
            </label>
            <label>
              Date and time
              <input
                required
                type="datetime-local"
                name="starts"
                defaultValue={localInput(
                  new Date(
                    editing?.starts ||
                      Math.ceil((Date.now() + 1800000) / 900000) * 900000,
                  ),
                )}
              />
            </label>
            <small className="zone">
              <Clock3 size={14} />
              {zone.replaceAll("_", " ")}
            </small>
            <label>
              Duration
              <select name="duration" defaultValue={editing?.duration || 30}>
                {[15, 30, 45, 60, 90, 120].map((n) => (
                  <option key={n} value={n}>
                    {n} minutes
                  </option>
                ))}
              </select>
            </label>
            <p className="note">
              The invite link works once you start the room. Participants need
              access to this site.
            </p>
            {error && (
              <p role="alert" className="error">
                {error}
              </p>
            )}
            <button disabled={busy} className="primary full">
              {busy ? "Saving…" : editing ? "Save changes" : "Schedule meeting"}
            </button>
          </form>
        </Modal>
      )}
      {saved && (
        <Modal title="Meeting scheduled" onClose={close}>
          <h3>{saved.title}</h3>
          <p>
            {when(saved.starts)} · {zone} · {saved.duration} min
          </p>
          <label>
            Meeting link
            <input
              readOnly
              value={invitation(saved.code)}
              onFocus={(e) => e.target.select()}
            />
          </label>
          <div className="actions">
            <button className="primary" onClick={() => copy(saved.code)}>
              <Copy size={16} />
              Copy invite link
            </button>
            <button onClick={() => calendarFile(saved)}>
              <Download size={16} />
              Calendar file
            </button>
          </div>
          {feedback && <p role="status">{feedback}</p>}
        </Modal>
      )}
      {cancel && (
        <Modal title="Cancel this meeting?" onClose={close}>
          <p>
            {cancel.title} on {when(cancel.starts)} will be removed from your
            schedule and its link will close.
          </p>
          {error && <p role="alert">{error}</p>}
          <div className="actions">
            <button onClick={close}>Keep meeting</button>
            <button className="danger" disabled={busy} onClick={cancelMeeting}>
              Cancel meeting
            </button>
          </div>
        </Modal>
      )}
    </section>
  );
}
