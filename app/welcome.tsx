import type { ReactNode } from "react";
import { AudioLines, Captions, Hand, Headphones, LockKeyhole, Plus } from "lucide-react";
import { Brand, SpeakerTest } from "./ui";
import "./welcome.css";

const guide = [
  {
    icon: Headphones,
    title: "Listen in your language",
    description: "Pick the language you want to hear. Vanii plays the translation after each spoken phrase.",
    setting: "Listening language",
  },
  {
    icon: Captions,
    title: "Read along as people speak",
    description: "Choose a separate caption language. You can listen in English while reading in Hindi.",
    setting: "Caption language",
  },
  {
    icon: Hand,
    title: "Take part with signs",
    description: "Watch dictionary signs or use your camera to share supported words in Indian, American or British Sign Language.",
    setting: "Communication mode",
  },
];

export function Welcome({ invited, children }: { invited: boolean; children: ReactNode }) {
  const headline = invited ? "Join your" : "One meeting.";
  const emphasis = invited ? "meeting." : "Your language.";

  return (
    <div className="welcome" id="welcome">
      <a className="welcome-skip" href="#sign-in">Skip to sign-in</a>
      <header className="welcome-width welcome-header">
        <a href="#welcome" aria-label="Vanii home"><Brand /></a>
        <nav aria-label="Website navigation">
          <a href="#meeting-tools"><span className="welcome-nav-full">Meeting guide</span><span className="welcome-nav-short">Guide</span></a>
          <a href="#help">Help</a>
          <a className="welcome-signin-link" href="#sign-in">Sign in</a>
        </nav>
      </header>
      <main>
        <section className="welcome-width welcome-hero" aria-labelledby="welcome-title">
          <img className="welcome-photo" src="./welcome-call.webp" width="1120" height="840"
            alt="A participant talking with a colleague on a video call." fetchPriority="high" />
          <div className="welcome-wave" aria-hidden="true">
            {[8, 14, 22, 12, 30, 38, 20, 31, 17, 26, 13, 8].map((height, index) => (
              <i key={index} style={{ height, animationDelay: (index * 65) + "ms" }} />
            ))}
          </div>
          <div className="welcome-hero-copy">
            <p className="welcome-category"><AudioLines size={20} aria-hidden="true" /> Multilingual video meetings</p>
            <h1 id="welcome-title" aria-label={headline + " " + emphasis}>
              {headline}<br />
              <em className="welcome-typed" aria-hidden="true" key={emphasis}>
                {Array.from(emphasis, (letter, index) => (
                  <span key={index} style={{ animationDelay: (150 + index * 56) + "ms" }}>{letter}</span>
                ))}
              </em>
            </h1>
            <p className="welcome-lead">{invited
              ? "Sign in with Google to open your invitation. You can choose your languages before joining the room."
              : "Speak, listen or sign together. Each person chooses the language they hear and the captions they read."}</p>
            <div id="sign-in" className="welcome-auth" tabIndex={-1}>{children}</div>
            <p className="welcome-device-note"><LockKeyhole size={14} aria-hidden="true" /> Your mic and camera start off.</p>
          </div>
        </section>

        <section className="welcome-width welcome-guide" id="meeting-tools" aria-labelledby="guide-heading">
          <div className="welcome-section-heading">
            <h2 id="guide-heading">Choose how you <em>join in.</em></h2>
            <p>Find these controls under <strong>Languages</strong> in your meeting.</p>
          </div>
          <div className="welcome-guide-grid">
            {guide.map(({ icon: Icon, title, description, setting }) => (
              <article key={setting}>
                <span className="welcome-guide-icon"><Icon size={23} aria-hidden="true" /></span>
                <h3>{title}</h3>
                <p>{description}</p>
                <small>Room setting <span>·</span> <strong>{setting}</strong></small>
              </article>
            ))}
          </div>
        </section>

        <section className="welcome-width welcome-help" id="help" aria-label="Help before joining">
          <div className="welcome-sound">
            <picture>
              <source srcSet="./welcome-audio.webp" type="image/webp" />
              <img src="./conversation.png" width="420" height="315" loading="lazy" alt="" />
            </picture>
            <div>
              <h2>Check your sound</h2>
              <p>Play two tones through the speaker or headset you’ll use for the call.</p>
              <SpeakerTest />
            </div>
          </div>
          <div className="welcome-questions">
            <h2>Before your first call</h2>
            <details>
              <summary>How do I join a meeting?<Plus size={18} aria-hidden="true" /></summary>
              <p>Open your invitation and sign in with Google. If you have a room code, sign in and choose <strong>Join with a code</strong>. For scheduled calls, the host opens the room first.</p>
            </details>
            <details>
              <summary>Can I plan a call for later?<Plus size={18} aria-hidden="true" /></summary>
              <p>Choose <strong>Schedule a meeting</strong> after sign-in. Pick a date and time, then share the invitation link. You can also download the event for your calendar.</p>
            </details>
            <details>
              <summary>When do captions and translations start?<Plus size={18} aria-hidden="true" /></summary>
              <p>Captions begin when a participant turns on their mic and speaks. The first call may take longer while language models download. Choose <strong>Original voices</strong> whenever you want to hear the speaker directly.</p>
            </details>
            <details>
              <summary>Can I test my microphone and camera?<Plus size={18} aria-hidden="true" /></summary>
              <p>After sign-in, open <strong>Device check</strong> to try your microphone and camera before entering a room.</p>
            </details>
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
