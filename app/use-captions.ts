import { useEffect, useRef, useState } from "react";
import { Message, speechText } from "./studio";

export function useCaptions(messages: Message[], target: string, live: Message | null) {
  const cache = useRef(new Map<string, string>());
  const pending = useRef(new Set<string>());
  const mounted = useRef(true);
  const [, refresh] = useState(0);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);
  useEffect(() => {
    const captions = live ? [live, ...messages.slice().reverse()] : messages;
    for (const m of captions) {
      if (!m.kind.startsWith("caption") || m.lang === target) continue;
      const key = target + ":" + m.id;
      if (pending.current.has(key) || cache.current.has(key)) continue;
      pending.current.add(key);
      void speechText(m.text, m.lang, target).catch(() => "").then(text => {
        pending.current.delete(key);
        if (!mounted.current) return;
        cache.current.set(key, text);
        if (cache.current.size > 1000) cache.current.delete(cache.current.keys().next().value!);
        refresh(count => count + 1);
      });
    }
  }, [messages, live, target]);
  return (m: Message) => m.lang === target ? m.text : cache.current.get(target + ":" + m.id);
}
