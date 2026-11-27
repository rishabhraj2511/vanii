import {
  sqliteTable,
  text,
  integer,
  index,
  uniqueIndex,
} from "drizzle-orm/sqlite-core";
export const rooms = sqliteTable(
  "rooms",
  {
    code: text().primaryKey(),
    title: text().notNull(),
    host: text().notNull(),
    expires: integer().notNull(),
    organizer: text(),
    starts: integer(),
    duration: integer(),
    zone: text(),
    requestKey: text(),
  },
  (t) => [
    index("agenda").on(t.organizer, t.starts),
    uniqueIndex("booking_request").on(t.organizer, t.requestKey),
  ],
);
export const members = sqliteTable(
  "members",
  {
    id: text().primaryKey(),
    room: text()
      .notNull()
      .references(() => rooms.code, { onDelete: "cascade" }),
    secret: text().notNull(),
    googleSubject: text(),
    name: text().notNull(),
    hand: integer().notNull().default(0),
    seen: integer().notNull(),
  },
  (t) => [index("roster").on(t.room, t.seen)],
);
export const events = sqliteTable(
  "events",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    room: text()
      .notNull()
      .references(() => rooms.code, { onDelete: "cascade" }),
    sender: text().notNull(),
    name: text().notNull(),
    target: text().notNull(),
    kind: text().notNull(),
    body: text().notNull(),
    created: integer().notNull(),
  },
  (t) => [index("feed").on(t.room, t.id)],
);

export const googleLinks = sqliteTable("google_links", {
  owner: text().primaryKey(),
  subject: text().unique(),
  email: text(),
  challenge: text(),
  challengeExpires: integer(),
});

export const screenFrames = sqliteTable(
  "screen_frames",
  {
    sender: text()
      .primaryKey()
      .references(() => members.id, { onDelete: "cascade" }),
    room: text()
      .notNull()
      .references(() => rooms.code, { onDelete: "cascade" }),
    jpeg: text().notNull(),
    updated: integer().notNull(),
  },
  (t) => [index("active_screen").on(t.room, t.updated)],
);

export const googleSessions = sqliteTable(
  "google_sessions",
  {
    tokenHash: text().primaryKey(),
    challenge: text().notNull().unique(),
    subject: text().notNull(),
    email: text().notNull(),
    displayName: text().notNull(),
    created: integer().notNull(),
    expires: integer().notNull(),
  },
  (t) => [index("sessions_expiry").on(t.expires)],
);
