import { useEffect, useState } from "react";
import { Message, speechText } from "./studio";

export function useCaptions(messages: Message[], target: string) {
  const [lines, setLines] = useState(new Map<string, string>());
  useEffect(() => {
    let current = true;
    async function update() {
      for (const m of [...messages].reverse()) {
        if (m.kind !== "caption" || m.lang === target) continue;
        const key = target + ":" + m.id;
        if (lines.has(key)) continue;
        let text: string;
        try { text = await speechText(m.text, m.lang, target); }
        catch { text = ""; }
        if (!current) return;
        setLines(previous => {
          const next = new Map(previous);
          next.set(key, text);
          if (next.size > 1000) next.delete(next.keys().next().value!);
          return next;
        });
      }
    }
    void update();
    return () => { current = false; };
  }, [messages, target]);
  return (m: Message) => m.lang === target ? m.text : lines.get(target + ":" + m.id);
}
