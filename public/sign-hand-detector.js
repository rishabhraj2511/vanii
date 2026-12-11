const vision = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.22-rc.20250304';
const handModel = 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task';
const cdn = 'https://cdn.jsdelivr.net/npm/';
const wasmDirectory = cdn + '@tensorflow/tfjs-backend-wasm@4.22.0/dist/';
let runtime;

function loadScript(url, integrity) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.crossOrigin = 'anonymous';
    script.integrity = integrity;
    script.onload = resolve;
    script.onerror = () => { script.remove(); reject(Error('Hand tracking download failed')); };
    script.src = url;
    document.head.append(script);
  });
}

async function loadWasmRuntime() {
  if (!globalThis.tf) await loadScript(cdn + '@tensorflow/tfjs@4.22.0/dist/tf.min.js', 'sha384-vE8hbVJ4lezako5rlvE7bY0BVzWlFhZncPlckrqNwcUQpVtgbENTgZ8TBbnPjZre');
  if (!globalThis.tf.wasm) await loadScript(wasmDirectory + 'tf-backend-wasm.min.js', 'sha384-8zJmraBl5B7v26aoZux6x4HhlWKyW2wD1RVC4LUkQxHS99ATPEvmsTL6D44t0Acv');
  if (!globalThis.handPoseDetection) {
    await loadScript(cdn + '@tensorflow-models/hand-pose-detection@2.0.1/dist/hand-pose-detection.min.js', 'sha384-i6CbDrUnvLVXa+pIMpkX0yLzM4eQzlhugNq6jFntYXTGMnhk+JcchzouxFLI/xQX');
  }
  const tf = globalThis.tf;
  tf.wasm.setWasmPaths(wasmDirectory);
  tf.wasm.setThreadsCount(1);
  if (!await tf.setBackend('wasm')) throw Error('CPU hand tracking unavailable');
  await tf.ready();
  return globalThis.handPoseDetection;
}

async function cpuDetector() {
  runtime ??= loadWasmRuntime().catch(error => { runtime = undefined; throw error; });
  const hands = await runtime;
  const detector = await hands.createDetector(hands.SupportedModels.MediaPipeHands, {
    runtime: 'tfjs', modelType: 'lite', maxHands: 2,
  });
  return {
    async detect(canvas) {
      const hands = await detector.estimateHands(canvas);
      return hands.map(hand => hand.keypoints.map(point => ({
        x: point.x / canvas.width, y: point.y / canvas.height,
      })));
    },
    close: () => detector.dispose(),
  };
}

async function graphicsDetector(signal) {
  const { FilesetResolver, HandLandmarker } = await import(vision + '/vision_bundle.mjs');
  const files = await FilesetResolver.forVisionTasks(vision + '/wasm');
  signal.throwIfAborted();
  const detector = await HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: handModel, delegate: 'CPU' }, runningMode: 'IMAGE', numHands: 2,
  });
  return { detect: canvas => detector.detect(canvas).landmarks, close: () => detector.close() };
}

export async function createHandDetector(signal, warmup) {
  // Evaluate an actual frame before announcing readiness. Some runtimes load
  // successfully but cannot run the graph on this device.
  for (const [profile, create] of [['cpu', cpuDetector], ['graphics', graphicsDetector]]) {
    signal.throwIfAborted();
    let detector;
    try {
      detector = await create(signal);
      signal.throwIfAborted();
      await detector.detect(warmup);
      return { ...detector, profile };
    } catch (error) {
      if (detector) {
        try { detector.close(); } catch { /* Initialization already released the graph. */ }
      }
      if (profile === 'graphics') throw error;
    }
  }
}
