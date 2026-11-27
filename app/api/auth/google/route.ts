import { env } from "cloudflare:workers";
import { createRemoteJWKSet, jwtVerify } from "jose";
import { fromPages } from "../../../../lib/pages-origin";
import { googleClientId } from "../../../../lib/google-identity";
import {
  challengeCookie,
  challengeSeconds,
  digest,
  publicProfile,
  readCookie,
  sameOriginJSON,
  sessionCookie,
  sessionToken,
  sessionSeconds,
  setCookie,
} from "../../../../lib/vanii-session";

export const dynamic = "force-dynamic";
const keys = createRemoteJWKSet(
  new URL("https://www.googleapis.com/oauth2/v3/certs"),
);
function reply(data: unknown, status = 200, cookies: string[] = []) {
  const response = Response.json(data, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
  for (const cookie of cookies) response.headers.append("Set-Cookie", cookie);
  return response;
}
export async function POST(req: Request) {
  if (!sameOriginJSON(req))
    return reply({ error: "Open Vanii in this tab and try again." }, 403);
  const raw = await req.text();
  if (raw.length > 20000) return reply({ error: "Request too large." }, 413);
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    return reply({ error: "Invalid sign-in request." }, 400);
  }
  const now = Date.now();
  const pages = fromPages(req);
  let proof = "";
  if (pages && (body?.action === "begin" || body?.action === "complete")) {
    if (typeof body.verifier !== "string" || !/^[a-f0-9-]{72}$/.test(body.verifier))
      return reply({error: "Restart Google sign-in in this tab."}, 400);
    proof = "." + await digest(body.verifier);
  }
  if (body?.action === "begin") {
    const nonce = now + "." + crypto.randomUUID() + proof;
    if (pages) return reply({ nonce });
    return reply({ nonce }, 200, [
      setCookie(challengeCookie, nonce, challengeSeconds),
    ]);
  }
  const db = env.DB!;
  if (body?.action === "logout") {
    const token = sessionToken(req);
    if (token)
      await db
        .prepare("UPDATE google_sessions SET expires=0 WHERE tokenHash=?")
        .bind(await digest(token))
        .run();
    if (pages) return reply({ signedIn: false });
    return reply({ signedIn: false }, 200, [
      setCookie(sessionCookie, "", 0),
      setCookie(challengeCookie, "", 0),
    ]);
  }
  if (body?.action !== "complete" || typeof body.credential !== "string")
    return reply(
      { error: "Google did not provide a sign-in credential." },
      400,
    );
  const nonce = pages && typeof body.nonce === "string" ? body.nonce : readCookie(req, challengeCookie);
  const issued = Number(nonce.split(".")[0]);
  if (
    !/^\d{13}\.[a-f0-9-]{36}$/.test(pages ? nonce.slice(0, 50) : nonce) ||
    (pages && nonce.slice(50) !== proof) ||
    issued > now ||
    now - issued >= challengeSeconds * 1000
  )
    return reply(
      { error: "Your sign-in request expired. Please try again." },
      401,
    );
  let claims;
  try {
    ({ payload: claims } = await jwtVerify(body.credential, keys, {
      algorithms: ["RS256"],
      audience: googleClientId,
      issuer: ["https://accounts.google.com", "accounts.google.com"],
      requiredClaims: ["exp", "iat", "sub", "email", "nonce"],
    }));
  } catch {
    return reply(
      { error: "Google sign-in could not be verified. Please try again." },
      401,
    );
  }
  if (
    claims.nonce !== nonce ||
    !claims.sub ||
    claims.email_verified !== true ||
    typeof claims.email !== "string" ||
    (claims.azp && claims.azp !== googleClientId)
  )
    return reply(
      { error: "Please use a verified Google account and try again." },
      401,
    );
  const user = {
    subject: claims.sub,
    email: claims.email,
    displayName:
      typeof claims.name === "string" && claims.name.trim()
        ? claims.name.trim().slice(0, 90)
        : claims.email,
  };
  const owner = "google:" + user.subject;
  const token = (crypto.randomUUID() + crypto.randomUUID()).replaceAll("-", "");
  const writes = [
    db
      .prepare("DELETE FROM google_sessions WHERE expires<=? AND created<=?")
      .bind(now, now - challengeSeconds * 1000),
    db
      .prepare(
        "INSERT INTO google_sessions(tokenHash,challenge,subject,email,displayName,created,expires) VALUES(?,?,?,?,?,?,?)",
      )
      .bind(
        await digest(token),
        await digest(nonce),
        user.subject,
        user.email,
        user.displayName,
        now,
        now + sessionSeconds * 1000,
      ),
    db
      .prepare(
        "UPDATE rooms SET organizer=? WHERE organizer=(SELECT 'account:'||owner FROM google_links WHERE subject=?)",
      )
      .bind(owner, user.subject),
  ];
  if (
    typeof body.guestKey === "string" &&
    /^[a-f0-9-]{72}$/.test(body.guestKey)
  ) {
    writes.push(
      db
        .prepare("UPDATE rooms SET organizer=? WHERE organizer=?")
        .bind(owner, "device:" + (await digest(body.guestKey))),
    );
  }
  try {
    await db.batch(writes);
  } catch (e) {
    if (/unique constraint/i.test(String(e)))
      return reply(
        {
          error:
            "This sign-in request has already been used. Please try again.",
        },
        409,
      );
    throw e;
  }
  if (pages) return reply({ ...publicProfile(user), token });
  return reply(publicProfile(user), 200, [
    setCookie(sessionCookie, token, sessionSeconds),
    setCookie(challengeCookie, "", 0),
  ]);
}
