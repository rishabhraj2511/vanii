"use client";
import { useEffect, useRef, useState } from "react";
import { Link2 } from "lucide-react";
import { googleClientId } from "../lib/google-identity";
type Identity = {
  initialize: (options: {
    client_id: string;
    nonce: string;
    callback: (r: { credential: string }) => void;
    auto_select: boolean;
  }) => void;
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
      tag.src = "https://accounts.google.com/gsi/client";
      tag.async = true;
      const fail = () => {
        tag.remove();
        scriptReady = undefined;
        reject(
          Error(
            "Google sign-in could not load. Check your connection and try again.",
          ),
        );
      };
      tag.onload = () => (identity() ? resolve() : fail());
      tag.onerror = fail;
      document.head.appendChild(tag);
    });
  }
  return scriptReady;
}
async function request(action?: string, credential?: string) {
  const r = await fetch(
    "/api/google-link",
    action
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ action, credential }),
        }
      : { cache: "no-store" },
  );
  const data = (await r.json()) as {
    email?: string;
    nonce?: string;
    error?: string;
  };
  if (!r.ok) throw Error(data.error || "Google connection unavailable.");
  return data;
}
export function GoogleConnection() {
  const [email, E] = useState<string | null>(null),
    [step, S] = useState<"loading" | "idle" | "working" | "choose">("loading"),
    [note, N] = useState(""),
    mount = useRef<HTMLDivElement>(null),
    alive = useRef(false);
  useEffect(() => {
    alive.current = true;
    request()
      .then((r) => {
        if (alive.current) E(r.email || null);
      })
      .catch((e) => {
        if (alive.current) N(e.message);
      })
      .finally(() => {
        if (alive.current) S("idle");
      });
    return () => {
      alive.current = false;
    };
  }, []);
  async function begin() {
    S("working");
    N("");
    try {
      const [, r] = await Promise.all([loadIdentity(), request("begin")]);
      if (!alive.current || !mount.current) return;
      identity()!.initialize({
        client_id: googleClientId,
        nonce: r.nonce!,
        auto_select: false,
        callback: async ({ credential }) => {
          if (!alive.current) return;
          S("working");
          try {
            const result = await request("complete", credential);
            if (alive.current) {
              E(result.email || null);
              N("Google account connected.");
            }
          } catch (e) {
            if (alive.current) N((e as Error).message);
          } finally {
            if (alive.current) {
              mount.current?.replaceChildren();
              S("idle");
            }
          }
        },
      });
      mount.current.replaceChildren();
      identity()!.renderButton(mount.current, {
        theme: "outline",
        size: "large",
        text: "continue_with",
        shape: "rectangular",
      });
      S("choose");
    } catch (e) {
      N((e as Error).message);
      S("idle");
    }
  }
  async function disconnect() {
    S("working");
    try {
      await request("disconnect");
      E(null);
      N("Google account disconnected.");
    } catch (e) {
      N((e as Error).message);
    } finally {
      S("idle");
    }
  }
  return (
    <section className="connection-settings">
      <h3>Google account</h3>
      <p>
        {email
          ? "Connected as " + email
          : "Connect a verified Google identity to your Vanii profile."}
      </p>
      {step === "idle" && (
        <button onClick={email ? disconnect : begin}>
          <Link2 size={16} />
          {email ? "Disconnect Google" : "Connect with Google"}
        </button>
      )}
      {step === "working" && <p role="status">Contacting Google…</p>}
      <div ref={mount} />
      {step === "choose" && (
        <small>Select your account in the Google window.</small>
      )}
      <small role="status">{note}</small>
    </section>
  );
}
