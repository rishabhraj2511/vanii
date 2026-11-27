import { fromPages } from "./pages-origin";
import type { D1Database } from "@cloudflare/workers-types";

export const sessionCookie = "__Host-vanii_session";
export const challengeCookie = "__Host-vanii_challenge";
export const sessionSeconds = 7 * 86400;
export const challengeSeconds = 5 * 60;

export type GoogleUser = {
  subject: string;
  email: string;
  displayName: string;
};

export function readCookie(req: Request, name: string) {
  for (const part of (req.headers.get("cookie") || "").split(";")) {
    const cookie = part.trim();
    if (cookie.startsWith(name + "=")) return cookie.slice(name.length + 1);
  }
  return "";
}

export function setCookie(name: string, value: string, seconds: number) {
  return (
    name +
    "=" +
    value +
    "; Path=/; Secure; HttpOnly; SameSite=Lax; Max-Age=" +
    seconds
  );
}

export async function digest(value: string) {
  const bytes = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)),
  );
  return Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}

export function sessionToken(req: Request) {
  if (fromPages(req)) return req.headers.get("Authorization")?.match(/^Bearer ([0-9a-f]{64})$/)?.[1] || "";
  return readCookie(req, sessionCookie);
}

export async function sessionUser(db: D1Database, req: Request) {
  const token = sessionToken(req);
  if (!/^[0-9a-f]{64}$/.test(token)) return null;
  return db
    .prepare(
      "SELECT subject,email,displayName FROM google_sessions WHERE tokenHash=? AND expires>?",
    )
    .bind(await digest(token), Date.now())
    .first<GoogleUser>();
}

export function publicProfile(user: GoogleUser | null) {
  return user
    ? {
        signedIn: true,
        accountId: user.subject,
        email: user.email,
        displayName: user.displayName,
      }
    : { signedIn: false };
}

export function sameOriginJSON(req: Request) {
  const site = req.headers.get("sec-fetch-site"),
    origin = req.headers.get("origin");
  return (
    req.headers.get("content-type")?.split(";")[0]?.trim() ===
      "application/json" &&
    (fromPages(req) || ((!site || site === "same-origin" || site === "none") &&
    (!origin || site === "same-origin" || origin === new URL(req.url).origin)))
  );
}
