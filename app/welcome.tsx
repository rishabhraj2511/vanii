import type { ReactNode } from "react";
import { CalendarClock, Captions, Headphones, MicOff, MonitorUp, Video } from "lucide-react";
import { Brand } from "./ui";
import "./welcome.css";

const features = [
  {
    icon: Captions,
    title: "Follow live captions",
    description: "Read along with speech captions. Choose a listening language for supported translations.",
  },
  {
    icon: MonitorUp,
    title: "Share your screen",
    description: "Walk everyone through a document or presentation while the room chat stays open.",
  },
  {
    icon: CalendarClock,
    title: "Plan your next call",
    description: "Pick a time, send an invite link and download the event for your calendar.",
  },
];

export function Welcome({ invited, children }: { invited: boolean; children: ReactNode }) {
  return (
    <div className="welcome" id="welcome">
      <a className="skip-link" href="#sign-in">Skip to sign-in</a>
      <header className="welcome-header">
        <div className="welcome-width welcome-bar">
          <a href="#welcome" aria-label="Vanii home"><Brand /></a>
          <nav aria-label="Website navigation">
            <a href="#meeting-tools">Meeting tools</a>
            <a href="#help">Help</a>
            <a className="welcome-signin-link" href="#sign-in">Sign in</a>
          </nav>
        </div>
      </header>
      <main>
        <section className="welcome-hero">
          <div className="welcome-width welcome-hero-grid">
            <div>
              <p className="welcome-category"><Video size={17} aria-hidden="true" /> Multilingual video meetings</p>
              <h1>{invited ? <>Join your <em>meeting.</em></> : <>Meet in your <em>own language.</em></>}</h1>
              <p className="welcome-lead">
                {invited
                  ? "Your invitation is ready. Sign in with Google, then choose your name and language before you join."
                  : "Talk, type or sign in the same room. Sign in with Google to start a meeting, join with a code or schedule a call."}
              </p>
              <div id="sign-in" tabIndex={-1} className="welcome-auth">{children}</div>
              <p className="welcome-device-note"><MicOff size={15} aria-hidden="true" /> Your mic and camera start off.</p>
            </div>
            <figure className="welcome-art">
              <img src="./conversation.png" alt="" width="1152" height="864" fetchPriority="high" />
            </figure>
          </div>
        </section>
        <section id="meeting-tools" className="welcome-width welcome-features" aria-labelledby="tools-title">
          <h2 id="tools-title">Inside a Vanii meeting</h2>
          <div className="welcome-feature-grid">
            {features.map(({ icon: Icon, title, description }) => (
              <article key={title}>
                <span className="welcome-feature-icon"><Icon size={23} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{description}</p>
              </article>
            ))}
          </div>
        </section>
        <section id="help" className="welcome-help" aria-labelledby="help-title">
          <div className="welcome-width welcome-help-grid">
            <div>
              <Headphones size={26} aria-hidden="true" />
              <h2 id="help-title">Before your first call</h2>
            </div>
            <div className="welcome-questions">
              <details>
                <summary>How do I join with an invitation?</summary>
                <p>Open your meeting link and sign in with Google. If you have a code instead, sign in, choose <strong>Join with a code</strong> and paste it. For a scheduled call, the host starts the room first.</p>
              </details>
              <details>
                <summary>How do I set my languages?</summary>
                <p>Open <strong>My preferences</strong> in the workspace. Pick the language you speak and the one you want to hear. Each speaker can turn on captions in the room. Translation availability depends on the browser and language pair.</p>
              </details>
              <details>
                <summary>Can I check my devices first?</summary>
                <p>Yes. Open <strong>Device check</strong> in the workspace to preview your camera or test your microphone. Your browser asks for permission when you start a test.</p>
              </details>
            </div>
          </div>
        </section>
      </main>
      <footer className="welcome-width welcome-footer">
        <a href="#welcome" aria-label="Vanii home"><Brand /></a>
        <a href="#sign-in">Back to sign-in</a>
      </footer>
    </div>
  );
}
