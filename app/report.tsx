"use client";
import { useState } from "react";
import { Download } from "lucide-react";
import type { Message } from "./studio";
type Details = {
  title: string;
  time: number;
  duration: number;
  people: number;
  records: Message[];
};
export function MeetingReport({ info }: { info: Details }) {
  const [summary, S] = useState(""),
    [status, N] = useState(""),
    [busy, B] = useState(false);
  const lines = info.records.map(
    (x) =>
      new Date(x.time).toLocaleTimeString() +
      " · " +
      x.name +
      " · " +
      x.text +
      (x.translated ? "\n" + x.translated : ""),
  );
  async function summarize() {
    B(true);
    N("Preparing summary…");
    try {
      const model = (window as any).Summarizer;
      if (!model || (await model.availability()) === "unavailable") {
        N(
          "On-device summaries are unavailable in this browser. You can download the meeting report.",
        );
        return;
      }
      const session = await model.create({
        type: "key-points",
        format: "plain-text",
        length: "short",
      });
      try {
        S(await session.summarize(lines.join("\n")));
        N("");
      } finally {
        session.destroy();
      }
    } catch {
      N("Summary unavailable for this text or language.");
    } finally {
      B(false);
    }
  }
  function download() {
    const report = [
      info.title,
      new Date(info.time).toLocaleString(),
      info.duration + " minute(s) · " + info.people + " participant(s)",
      summary,
      "Shared transcript",
      ...lines,
    ]
      .filter(Boolean)
      .join("\n");
    const url = URL.createObjectURL(
      new Blob([report], { type: "text/plain;charset=utf-8" }),
    );
    const link = document.createElement("a");
    link.href = url;
    link.download = "vanii-meeting-report.txt";
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  return (
    <section className="report">
      <p>
        {lines.length
          ? lines.length + " contributions approved for export."
          : "This report contains the meeting details. Participants can opt in to include their group messages and captions."}
      </p>
      {summary && <p style={{ whiteSpace: "pre-wrap" }}>{summary}</p>}
      <div className="actions">
        <button onClick={download}>
          <Download size={16} />
          Download report
        </button>
        {!!lines.length && (
          <button disabled={busy} onClick={summarize}>
            Summarize on device
          </button>
        )}
      </div>
      <small role="status">{status}</small>
    </section>
  );
}
