import { handFrame, matchSign, sample } from './sign-motion.js';
import { createHandDetector } from './sign-hand-detector.js';

export async function readSigns(video, language, onSign, onReady, signal, training) {
  async function vocabulary(filename) {
    const response = await fetch(new URL(filename, import.meta.url), { signal });
    if (!response.ok) throw Error('Sign vocabulary unavailable');
    return (await response.json())[language];
  }
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  if (!context) throw Error('Camera frames unavailable');
  context.fillRect(0, 0, canvas.width, canvas.height);
  const detector = await createHandDetector(signal, canvas);
  const history = [];
  let exampleFrames = [];
  let lastTime = -1, gaps = 0, overflow = false;
  // Include inference time in the sampling interval, especially on mobile CPUs.
  const nextFrame = start => new Promise(resolve => setTimeout(resolve, Math.max(0, 110 - (performance.now() - start))));
  const raised = frame => frame.length && frame[0][1] < (language === 'BSL' ? .70 : .82);
  try {
    if (signal.aborted) return;
    const cpu = detector.profile === 'cpu';
    const words = await vocabulary(cpu ? './sign-cpu-templates.json' : './sign-templates.json');
    if (!words) throw Error('Unknown sign language');
    const references = Object.fromEntries(Object.entries(words).map(([word, ref]) => [word, cpu ? ref : [ref]]));
    const models = { ...references };
    if (signal.aborted) return;
    onReady(Object.keys(models));
    while (!signal.aborted) {
      const start = performance.now();
      if (video.readyState >= 2 && video.videoWidth && video.videoHeight && lastTime !== video.currentTime) {
        lastTime = video.currentTime;
        if (canvas.width !== 480 || canvas.height !== Math.round(480 * video.videoHeight / video.videoWidth)) {
          canvas.width = 480; canvas.height = Math.round(480 * video.videoHeight / video.videoWidth);
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const hands = await detector.detect(canvas);
        if (signal.aborted) break;
        const frame = handFrame(hands, video.videoWidth / video.videoHeight);
        // A signer can adapt a word to their signing style for this call.
        if (training?.current) {
          const request = training.current;
          const elapsed = performance.now() - request.start;
          if (elapsed >= 0 && elapsed < 2400) exampleFrames.push(frame);
          if (elapsed >= 2400) {
            const first = exampleFrames.findIndex(raised);
            const last = exampleFrames.findLastIndex(raised);
            const active = exampleFrames.slice(first, last + 1);
            const enough = active.filter(f => f.length).length >= 5;
            if (enough) models[request.word] = [...(references[request.word] || []), sample(active)];
            request.done(enough);
            training.current = null; exampleFrames = []; history.length = 0;
            gaps = 0; overflow = true;
          }
          await nextFrame(start);
          continue;
        }
        if (raised(frame)) {
          gaps = 0;
          if (history.length < 40) history.push(frame);
          else overflow = true;
        } else if (++gaps >= 3) {
          const word = overflow ? "" : matchSign(history, models, cpu ? .35 : .44);
          if (word) onSign(word);
          history.length = 0; overflow = false;
        }
      }
      await nextFrame(start);
    }
  } finally { detector.close(); }
}
