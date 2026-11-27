"use client";
import { useEffect, useRef, useState } from "react";
import { meetingFetch, onPages, setPagesSession } from "./transport";
import { Brand } from "./ui";
import { googleClientId } from "../lib/google-identity";
type Identity = {
  initialize: (options: {
    client_id: string;
    nonce: string;
    callback: (r: { credential: string }) => void;
    auto_select: boolean;
  }) => void;
  disableAutoSelect: () => void;
  renderButton: (el: HTMLElement, opts: object) => void;
};
const identity = () =>
  (window as unknown as { google?: { accounts?: { id?: Identity } } }).google
    ?.accounts?.id;
let scriptReady: Promise<void> | undefined;
function loadIdentity() {
  if (identity()) return Promise.resolve();
  if (!scriptReady) {
    scriptReady = new Promise<void>((resolve, reject) => {
      const tag = document.createElement("script");
      const failed = () => {
        clearTimeout(timeout);
        tag.onload = null;
        tag.onerror = null;
        tag.remove();
        reject(
          Error(
            "Google sign-in could not load. Check your connection and try again.",
          ),
        );
      };
      const timeout = setTimeout(failed, 15000);
      tag.src = "https://accounts.google.com/gsi/client";
      tag.async = true;
      tag.onerror = failed;
      tag.onload = () => {
        if (!identity()) {
          failed();
          return;
        }
        clearTimeout(timeout);
        resolve();
      };
      document.head.appendChild(tag);
    }).catch((error) => {
      scriptReady = undefined;
      throw error;
    });
  }
  return scriptReady;
}

export type Account = {
  signedIn: true;
  accountId: string;
  displayName: string;
  email: string;
};
export async function currentAccount(): Promise<Account | null> {
  const response = await meetingFetch("/api/profile", { cache: "no-store" });
  if (!response.ok) throw Error("Vanii could not check your session.");
  const data = (await response.json()) as Account | { signedIn: false };
  return data.signedIn ? (data as Account) : null;
}
async function authRequest(
  action: string,
  extra: Record<string, unknown> = {},
) {
  const response = await meetingFetch("/api/auth/google", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ action, ...extra }),
    cache: "no-store",
  });
  const data = (await response.json()) as { nonce?: string; error?: string; token?: string };
  if (!response.ok) throw Error(data.error || "Google sign-in is unavailable.");
  return data;
}
export async function logOut() {
  await authRequest("logout");
  setPagesSession();
  identity()?.disableAutoSelect();
}
function GoogleButton({
  onSuccess,
}: {
  onSuccess: (account: Account) => void;
}) {
  const mount = useRef<HTMLDivElement>(null),
    [attempt, retry] = useState(0),
    [note, setNote] = useState(""),
    [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    const el = mount.current!;
    const fail = (error: unknown) => {
      if (alive) {
        el.replaceChildren();
        setNote(
          error instanceof Error ? error.message : "Sign-in could not finish.",
        );
        setFailed(true);
      }
    };
    setFailed(false);
    setNote("Loading Google sign-in…");
    const verifier = onPages ? crypto.randomUUID() + crypto.randomUUID() : undefined;
    Promise.all([loadIdentity(), authRequest("begin", { verifier })])
      .then(([, r]) => {
        if (!alive) return;
        identity()!.initialize({
          client_id: googleClientId,
          nonce: r.nonce!,
          auto_select: false,
          callback: async ({ credential }) => {
            if (!alive) return;
            setNote("Signing you in…");
            try {
              let guestKey = null;
              try {
                guestKey = localStorage.getItem("vanii.organizer");
              } catch {}
              const result = await authRequest("complete", { credential, guestKey, nonce: r.nonce, verifier });
              if (onPages) {
                if (!result.token) throw Error("Vanii could not start your session.");
                setPagesSession(result.token);
              }
              const account = await currentAccount();
              if (!account)
                throw Error(
                  "Allow cookies for this website and try signing in again.",
                );
              if (alive) onSuccess(account);
            } catch (error) {
              fail(error);
            }
          },
        });
        identity()!.renderButton(el, {
          theme: "outline",
          size: "large",
          text: "continue_with",
          shape: "rectangular",
          width: Math.min(
            330,
            Math.floor(el.getBoundingClientRect().width) || 280,
          ),
        });
        setNote("");
      })
      .catch(fail);
    return () => {
      alive = false;
      el.replaceChildren();
    };
  }, [attempt, onSuccess]);
  return (
    <>
      <div className="google-button-slot" ref={mount} />
      {note && (
        <p role="status" className="signin-note">
          {note}
        </p>
      )}
      {failed && (
        <button onClick={() => retry((n) => n + 1)}>
          Retry Google sign-in
        </button>
      )}
    </>
  );
}
export function SignIn({
  onSuccess,
  checking,
  error,
  retry,
}: {
  onSuccess: (account: Account) => void;
  checking: boolean;
  error: string;
  retry: () => void;
}) {
  const [invite, setInvite] = useState(false);
  useEffect(
    () => setInvite(!!new URLSearchParams(location.search).get("join")),
    [],
  );
  return (
    <main className="signin-page">
      <section className="signin-card">
        <div className="signin-picture" aria-hidden="true" />
        <div className="signin-content">
          <Brand />
          <h1>{invite ? "Join your meeting" : "Sign in to Vanii"}</h1>
          <p>
            {invite
              ? "Continue with Google to open your meeting invitation."
              : "Use your Google account to start, schedule or join a meeting."}
          </p>
          {error ? (
            <>
              <p role="alert" className="signin-note">
                {error}
              </p>
              <button onClick={retry}>Try again</button>
            </>
          ) : checking ? (
            <p className="signin-note" role="status">
              Checking your session…
            </p>
          ) : (
            <GoogleButton onSuccess={onSuccess} />
          )}
        </div>
      </section>
    </main>
  );
}
