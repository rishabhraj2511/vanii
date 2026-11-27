import { env } from "cloudflare:workers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { getChatGPTUser } from "../../chatgpt-auth";
import { googleClientId } from "../../../lib/google-identity";

export const dynamic = "force-dynamic";
const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
const json = (v: unknown, status = 200) =>
  Response.json(v, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
export async function GET() {
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Log in to Vanii first." }, 401);
  const link = await env
    .DB!.prepare(
      "SELECT email FROM google_links WHERE owner=? AND subject IS NOT NULL",
    )
    .bind(user.userId)
    .first<{ email: string }>();
  return json({ email: link?.email ?? null });
}
export async function POST(req: Request) {
  if (
    req.headers.get("sec-fetch-site") === "cross-site" ||
    !req.headers.get("content-type")?.includes("application/json")
  )
    return json({ error: "Invalid request." }, 403);
  const user = await getChatGPTUser();
  if (!user) return json({ error: "Log in to Vanii first." }, 401);
  const db = env.DB!;
  const raw = await req.text();
  if (raw.length > 20000) return json({ error: "Invalid credential." }, 400);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return json({ error: "Invalid request." }, 400);
  }
  if (body?.action === "disconnect") {
    await db
      .prepare("DELETE FROM google_links WHERE owner=?")
      .bind(user.userId)
      .run();
    return json({ ok: true });
  }
  if (body?.action === "begin") {
    const nonce = crypto.randomUUID();
    await db
      .prepare(
        "INSERT INTO google_links(owner,challenge,challengeExpires) VALUES(?,?,?) ON CONFLICT(owner) DO UPDATE SET challenge=excluded.challenge,challengeExpires=excluded.challengeExpires",
      )
      .bind(user.userId, nonce, Date.now() + 300000)
      .run();
    return json({ nonce });
  }
  if (body?.action !== "complete" || typeof body.credential !== "string")
    return json({ error: "No Google credential received." }, 400);
  let payload;
  try {
    ({ payload } = await jwtVerify(body.credential, keys, {
      algorithms: ["RS256"],
      issuer: ["accounts.google.com", "https://accounts.google.com"],
      audience: googleClientId,
      requiredClaims: ["exp", "iat", "sub", "nonce", "email"],
    }));
  } catch {
    return json(
      { error: "Google could not verify this sign-in. Try connecting again." },
      401,
    );
  }
  if (
    !payload.sub ||
    typeof payload.email !== "string" ||
    payload.email_verified !== true ||
    typeof payload.nonce !== "string"
  )
    return json({ error: "Use a verified Google account." }, 401);
  try {
    const changed = await db
      .prepare(
        "UPDATE google_links SET subject=?,email=?,challenge=NULL,challengeExpires=NULL WHERE owner=? AND challenge=? AND challengeExpires>?",
      )
      .bind(payload.sub, payload.email, user.userId, payload.nonce, Date.now())
      .run();
    if (!changed.meta.changes)
      return json(
        { error: "This connection request expired. Please try again." },
        409,
      );
  } catch (e) {
    if (/UNIQUE constraint/i.test(String(e)))
      return json(
        {
          error:
            "This Google account is already connected to another Vanii profile.",
        },
        409,
      );
    throw e;
  }
  return json({ email: payload.email });
}
