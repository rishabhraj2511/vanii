import { handFrame, matchSign, sample } from './sign-motion.js';
const vision = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
const modelUrl = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';

export async function readSigns(video, language, onSign, onReady, signal, training) {
  const [{ FilesetResolver, HandLandmarker }, templates] = await Promise.all([
    import(vision + '/vision_bundle.mjs'),
    fetch(new URL('./sign-templates.json', import.meta.url)).then(r => {
      if (!r.ok) throw Error('Sign vocabulary unavailable');
      return r.json();
    }),
  ]);
  const words = templates[language];
  if (!words) throw Error('Unknown sign language');
  const models = Object.fromEntries(Object.entries(words).map(([word, ref]) => [word, [ref]]));
  let exampleFrames = [];
  if (signal.aborted) return;
  const files = await FilesetResolver.forVisionTasks(vision + '/wasm');
  const detector = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: modelUrl, delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 2,
  });
  const history = [];
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d');
  let lastTime = -1, gaps = 0, overflow = false;
  const raised = frame => frame.length && frame[0][1] < (language === 'BSL' ? .70 : .82);
  try {
    if (!signal.aborted) onReady(Object.keys(models));
    while (!signal.aborted) {
      if (video.readyState >= 2 && lastTime !== video.currentTime) {
        lastTime = video.currentTime;
        if (canvas.width !== 480 || canvas.height !== Math.round(480 * video.videoHeight / video.videoWidth)) {
          canvas.width = 480; canvas.height = Math.round(480 * video.videoHeight / video.videoWidth);
        }
        context.drawImage(video, 0, 0, canvas.width, canvas.height);
        const result = detector.detect(canvas);
        const frame = handFrame(result.landmarks, video.videoWidth / video.videoHeight);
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
            if (enough) models[request.word] = [...(models[request.word] || []).slice(0, 1), sample(active)];
            request.done(enough);
            training.current = null; exampleFrames = []; history.length = 0;
            gaps = 0; overflow = true;
          }
          await new Promise(resolve => setTimeout(resolve, 115));
          continue;
        }
        if (raised(frame)) {
          gaps = 0;
          if (history.length < 40) history.push(frame);
          else overflow = true;
        } else if (++gaps >= 2) {
          const word = overflow ? "" : matchSign(history, models);
          if (word) onSign(word);
          history.length = 0; overflow = false;
        }
      }
      await new Promise(resolve => setTimeout(resolve, 115));
    }
  } finally { detector.close(); }
}
