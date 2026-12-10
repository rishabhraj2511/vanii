import {
  digest as hash,
  sameOriginJSON,
  sessionUser,
} from "../../../lib/vanii-session";
import { calendarAction, roomCode } from "./scheduling";
import { env } from "cloudflare:workers";
export const dynamic = "force-dynamic";
const json = (v: unknown, status = 200) =>
  Response.json(v, { status, headers: { "Cache-Control": "no-store" } });
const clip = (v: unknown, max: number) =>
  typeof v === "string" ? v.trim().slice(0, max) : "";
export async function POST(req: Request) {
  if (!sameOriginJSON(req))
    return json({ error: "Request origin mismatch." }, 403);
  const user = await sessionUser(env.DB!, req);
  if (!user) return json({ error: "Sign in with Google to use Vanii." }, 401);
  const owner = "google:" + user.subject;
  const raw = await req.text();
  if (raw.length > 225000) return json({ error: "Message is too large." }, 413);
  let b;
  try {
    b = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  if (!b || typeof b !== "object")
    return json({ error: "Invalid request." }, 400);
  if (b.action !== "screen" && raw.length > 50000)
    return json({ error: "Message is too large." }, 413);
  const db = env.DB!,
    now = Date.now(),
    cutoff = now - 120000,
    act = b.action;
  if (["schedule", "agenda", "reschedule", "cancel"].includes(act))
    return calendarAction(db, b, now, owner);
  let room = clip(b.room, 24).toUpperCase();
  if (act === "create" || act === "join") {
    await db.prepare("DELETE FROM rooms WHERE expires<?").bind(now).run();
    const id = crypto.randomUUID(),
      secret = crypto.randomUUID(),
      name = clip(b.name, 45);
    if (!name) return json({ error: "Enter your display name." }, 400);
    const token = await hash(secret);
    const insert = db.prepare(
      "INSERT INTO members (id,room,secret,name,seen,googleSubject) VALUES (?,?,?,?,?,?)",
    );
    let title = clip(b.title, 80) || "Instant meeting";
    let cursor = 0;
    let isHost = act === "create";
    if (act === "create") {
      room = roomCode();
      await db.batch([
        db
          .prepare(
            "INSERT INTO rooms (code,title,host,expires) VALUES (?,?,?,?)",
          )
          .bind(room, title, id, now + 12 * 3600000),
        insert.bind(id, room, token, name, now, user.subject),
      ]);
    } else {
      const record = await db
        .prepare(
          "SELECT title,host,organizer FROM rooms WHERE code=? AND expires>?",
        )
        .bind(room, now)
        .first<{ title: string; host: string; organizer: string | null }>();
      if (!record)
        return json(
          { error: "Meeting not found. Check the code or ask for a new link." },
          404,
        );
      title = record.title;
      if (record.organizer && !record.host && record.organizer !== owner)
        return json(
          {
            error: "The organizer has not started this scheduled meeting yet.",
          },
          409,
        );
      const results = await db.batch([
        db
          .prepare(
            "SELECT COALESCE(MAX(id),0) AS cursor FROM events WHERE room=?",
          )
          .bind(room),
        db
          .prepare(
            "INSERT INTO members(id,room,secret,name,seen,googleSubject) SELECT ?,?,?,?,?,? WHERE (SELECT COUNT(*) FROM members WHERE room=? AND seen>?)<8 AND EXISTS (SELECT 1 FROM rooms WHERE code=? AND expires>? AND (host!='' OR organizer=?))",
          )
          .bind(
            id,
            room,
            token,
            name,
            now,
            user.subject,
            room,
            cutoff,
            room,
            now,
            owner,
          ),
        db
          .prepare(
            "UPDATE rooms SET host=?,expires=? WHERE code=? AND host='' AND organizer=? AND EXISTS(SELECT 1 FROM members WHERE id=?)",
          )
          .bind(id, now + 12 * 3600000, room, owner, id),
      ]);
      if (!results[1].meta.changes)
        return json({ error: "All eight places in this room are taken." }, 409);
      isHost = Boolean(results[2].meta.changes);
      cursor = Number((results[0].results[0] as { cursor: number }).cursor);
    }
    return json({
      id,
      secret,
      room,
      title,
      name,
      host: isHost,
      cursor,
    });
  }
  const id = clip(b.id, 50),
    member = await db
      .prepare(
        "SELECT m.name,r.host FROM members m JOIN rooms r ON r.code=m.room WHERE m.id=? AND m.room=? AND m.secret=? AND m.googleSubject=? AND r.expires>?",
      )
      .bind(id, room, await hash(clip(b.secret, 50)), user.subject, now)
      .first<{ name: string; host: string }>();
  if (!member) return json({ error: "This meeting session has ended." }, 410);
  if (act === "audio") {
    const target = clip(b.target, 50);
    if (!target || target === id || typeof b.iv !== "string" ||
        !/^[A-Za-z0-9+/]{16}$/.test(b.iv) || typeof b.packet !== "string" ||
        b.packet.length > 20000 || !/^[A-Za-z0-9+/]+={0,2}$/.test(b.packet))
      return json({ error: "Invalid audio packet." }, 400);
    await db.prepare(
      "INSERT INTO events(room,sender,name,target,kind,body,created) SELECT ?,?,?,?,'audio',?,? WHERE EXISTS (SELECT 1 FROM members WHERE id=? AND room=? AND seen>?)",
    ).bind(room, id, member.name, target, JSON.stringify({ iv: b.iv, packet: b.packet }), now, target, room, cutoff).run();
    return json({ ok: true });
  }
  if (act === "screen") {
    if (b.jpeg === null) {
      await db
        .prepare("DELETE FROM screen_frames WHERE sender=?")
        .bind(id)
        .run();
      return json({ ok: true });
    }
    if (
      typeof b.jpeg !== "string" ||
      b.jpeg.length > 220000 ||
      !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*(?![\s\S])/.test(b.jpeg)
    )
      return json({ error: "Invalid screen frame." }, 400);
    await db
      .prepare(
        "INSERT INTO screen_frames(sender,room,jpeg,updated) VALUES(?,?,?,?) ON CONFLICT(sender) DO UPDATE SET jpeg=excluded.jpeg,updated=excluded.updated",
      )
      .bind(id, room, b.jpeg, now)
      .run();
    return json({ ok: true });
  }
  if (act === "poll") {
    const result = await db.batch([
      db.prepare("UPDATE members SET seen=? WHERE id=?").bind(now, id),
      db
        .prepare(
          "SELECT id,name,hand FROM members WHERE room=? AND seen>? ORDER BY rowid",
        )
        .bind(room, cutoff),
      db
        .prepare(
          "SELECT id,sender,name,kind,body,created FROM events WHERE room=? AND id>? AND (kind NOT IN ('audio','caption_partial') OR created>?) AND (target IN ('',?) OR (kind='chat' AND sender=?)) ORDER BY id LIMIT 150",
        )
        .bind(room, Math.max(0, Number(b.cursor) || 0), now - 8000, id, id),
      db
        .prepare(
          "SELECT sender,updated FROM screen_frames WHERE room=? AND sender!=? AND updated>?",
        )
        .bind(room, id, now - 8000),
      db
        .prepare(
          "SELECT sender,jpeg,updated FROM screen_frames WHERE room=? AND sender!=? AND updated>?",
        )
        .bind(room, id, Math.max(now - 8000, Number(b.screenSince) || 0)),
      db
        .prepare("DELETE FROM screen_frames WHERE room=? AND updated<?")
        .bind(room, now - 10000),
      db.prepare("DELETE FROM events WHERE room=? AND kind IN ('audio','caption_partial') AND created<?").bind(room, now - 8000),
    ]);
    return json({
      members: result[1].results,
      screens: result[3].results,
      frames: result[4].results,
      events: result[2].results,
      host: member.host,
    });
  }
  if (act === "leave" || act === "end") {
    if (act === "end" && member.host !== id)
      return json({ error: "Host access required." }, 403);
    if (act === "end")
      await db.prepare("DELETE FROM rooms WHERE code=?").bind(room).run();
    else
      await db.batch([
        db.prepare("DELETE FROM members WHERE id=?").bind(id),
        db
          .prepare(
            "UPDATE rooms SET host=COALESCE((SELECT id FROM members WHERE room=? AND seen>? ORDER BY rowid LIMIT 1),'') WHERE code=? AND host=?",
          )
          .bind(room, cutoff, room, id),
        db
          .prepare(
            "DELETE FROM rooms WHERE code=? AND NOT EXISTS(SELECT 1 FROM members WHERE room=? AND seen>?)",
          )
          .bind(room, room, cutoff),
      ]);
    return json({ ok: true });
  }
  if (act === "hand") {
    await db
      .prepare("UPDATE members SET hand=? WHERE id=?")
      .bind(b.raised ? now : 0, id)
      .run();
    return json({ ok: true });
  }
  if (act === "remove" || act === "lower") {
    if (member.host !== id || b.target === id)
      return json({ error: "Host access required." }, 403);
    await db
      .prepare(
        act === "remove"
          ? "DELETE FROM members WHERE id=? AND room=?"
          : "UPDATE members SET hand=0 WHERE id=? AND room=?",
      )
      .bind(clip(b.target, 50), room)
      .run();
    return json({ ok: true });
  }
  const target = clip(b.target, 50);
  if (!["signal", "chat", "caption", "caption_partial", "reaction"].includes(act))
    return json({ error: "Unknown action." }, 400);
  if (act === "signal" && !target)
    return json({ error: "Missing recipient." }, 400);
  const payload =
    act === "signal"
      ? b.data
      : {
          text: clip(b.text, 2000),
          lang: clip(b.lang, 8),
          ...(act.startsWith("caption") ? { utterance: clip(b.utterance, 80), revision: Math.min(1e7, Math.max(0, Number(b.revision) || 0)), ...(b.source === "sign" ? { source: "sign" } : {}) } : {}),
          exportable: act !== "caption_partial" && b.exportable === true && !target,
        };
  if (!payload || (act !== "signal" && !payload.text))
    return json({ error: "Empty message." }, 400);
  await db
    .prepare(
      "INSERT INTO events(room,sender,name,target,kind,body,created) VALUES(?,?,?,?,?,?,?)",
    )
    .bind(room, id, member.name, target, act, JSON.stringify(payload), now)
    .run();
  return json({ ok: true });
}
