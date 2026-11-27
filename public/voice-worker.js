import { createEspeak } from "./voices/dist/browser.js";

let engine;
let previous = Promise.resolve();
self.onmessage = ({ data, ports }) => {
  const port = ports[0];
  previous = previous.then(async () => {
    try {
      if (!engine)
        engine = await createEspeak({
          dataUrl: new URL("./voices/espeak-ng-data/", self.location.href),
          wasmUrl: new URL("./voices/wasm/espeak-ng.wasm", self.location.href),
        });
      await engine.loadVoice(data.language);
      const { samples, sampleRate } = engine.synthesize(data.text);
      port.postMessage({ samples, sampleRate }, [samples.buffer]);
    } catch {
      port.postMessage({
        error:
          "The selected voice could not load. Check your connection and try again.",
      });
    } finally {
      port.close();
    }
  });
};
