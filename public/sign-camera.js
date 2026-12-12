import { handFrame, matchExample, matchSign } from './sign-motion.js';
import { createHandDetector } from './sign-hand-detector.js';

export async function readSigns(video, language, onSign, onReady, signal, training) {
  async function vocabulary(filename) {
    const response = await fetch(new URL(filename, import.meta.url), { signal });
    if (!response.ok) throw Error('Sign vocabulary unavailable');
    return response.json();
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
    const [base, extra] = await Promise.all([
      vocabulary(cpu ? './sign-cpu-templates.json' : './sign-templates.json'),
      vocabulary('./signs/' + language.toLowerCase() + '.json').catch(() => ({})),
    ]);
    if (!base[language]) throw Error('Unknown sign language');
    const original = Object.fromEntries(Object.entries(base[language]).map(([word, ref]) => [word, cpu ? ref : [ref]]));
    const builtIn = { ...original };
    for (const [word, examples] of Object.entries(extra)) {
      builtIn[word] = [...(original[word] || []), ...examples];
    }
    const learned = new Map();
    if (signal.aborted) return;
    onReady(Object.keys(builtIn));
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
            const active = exampleFrames.filter(raised);
            const enough = active.length >= 5;
            if (enough) learned.set(request.word, active);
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
          const word = overflow ? "" : matchExample(history, learned) || matchSign(history, builtIn, cpu ? .35 : .44);
          if (word) onSign(word);
          history.length = 0; overflow = false;
        }
      }
      await nextFrame(start);
    }
  } finally { detector.close(); }
}
