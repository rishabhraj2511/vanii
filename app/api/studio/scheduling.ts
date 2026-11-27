import { getChatGPTUser } from "../../chatgpt-auth";
import type { D1Database } from "@cloudflare/workers-types";
export const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { "Cache-Control": "no-store" } });
export async function organizerKey(guest: unknown) {
  const user = await getChatGPTUser();
  if (user) return "account:" + user.userId;
  if (typeof guest !== "string" || !/^[a-f0-9-]{72}$/.test(guest)) return "";
  const digest = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(guest),
  );
  return (
    "device:" +
    Array.from(new Uint8Array(digest), (n) =>
      n.toString(16).padStart(2, "0"),
    ).join("")
  );
}
export function roomCode() {
  return crypto
    .randomUUID()
    .replaceAll("-", "")
    .slice(0, 12)
    .toUpperCase()
    .match(/.{4}/g)!
    .join("-");
}
const fields = "code,title,starts,duration,zone,(host!='') AS active";
export async function calendarAction(
  db: D1Database,
  b: Record<string, unknown>,
  now: number,
) {
  const owner = await organizerKey(b.guestKey);
  if (!owner)
    return reply(
      { error: "Sign in or enable device storage to manage your meetings." },
      401,
    );
  const code = String(b.room || "").slice(0, 18);
  if (b.action === "agenda") {
    const result = await db
      .prepare(
        "SELECT " +
          fields +
          " FROM rooms WHERE organizer=? AND expires>? ORDER BY starts",
      )
      .bind(owner, now)
      .all();
    return reply({ bookings: result.results });
  }
  if (b.action === "cancel") {
    const result = await db
      .prepare("DELETE FROM rooms WHERE code=? AND organizer=? AND host=''")
      .bind(code, owner)
      .run();
    return result.meta.changes
      ? reply({ ok: true })
      : reply(
          {
            error: "This meeting has started or is no longer on your schedule.",
          },
          409,
        );
  }
  const title = typeof b.title === "string" ? b.title.trim() : "",
    starts = Number(b.starts),
    duration = Number(b.duration),
    zone = String(b.zone || "");
  if (
    !title ||
    title.length > 80 ||
    !Number.isSafeInteger(starts) ||
    starts <= now ||
    !Number.isSafeInteger(duration) ||
    duration < 5 ||
    duration > 720
  )
    return reply(
      {
        error:
          "Enter a title, a future date and time, and a duration from 5 to 720 minutes.",
      },
      400,
    );
  try {
    new Intl.DateTimeFormat("en", { timeZone: zone }).format(starts);
  } catch {
    return reply({ error: "Choose a valid time zone." }, 400);
  }
  const expires = starts + Math.max(duration * 60000, 12 * 3600000);
  if (b.action === "reschedule") {
    const result = await db
      .prepare(
        "UPDATE rooms SET title=?,starts=?,duration=?,zone=?,expires=? WHERE code=? AND organizer=? AND host='' AND expires>?",
      )
      .bind(title, starts, duration, zone, expires, code, owner, now)
      .run();
    if (!result.meta.changes)
      return reply(
        { error: "This meeting has started or is no longer on your schedule." },
        409,
      );
    return reply({ code });
  }
  const key = String(b.requestKey || "");
  if (!/^[0-9a-f-]{36}$/.test(key))
    return reply({ error: "Please reopen the scheduling form." }, 400);
  const result = await db.batch([
    db
      .prepare(
        "INSERT INTO rooms (code,title,host,expires,organizer,starts,duration,zone,requestKey) VALUES (?,?,'',?,?,?,?,?,?) ON CONFLICT(organizer,requestKey) DO NOTHING",
      )
      .bind(roomCode(), title, expires, owner, starts, duration, zone, key),
    db
      .prepare("SELECT code FROM rooms WHERE organizer=? AND requestKey=?")
      .bind(owner, key),
  ]);
  return reply(result[1].results[0]);
}
