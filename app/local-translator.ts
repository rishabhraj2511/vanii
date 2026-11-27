// OPUS-MT models by Helsinki-NLP (Apache-2.0), converted to ONNX by Xenova.
// A listener explicitly installs one direction. Captions only enter the local
// inference call; remote requests fetch versioned runtime and model assets.
const runtimeUrl =
  "https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.7.2/dist/transformers.min.js";

const languagePacks = {
  "en-hi": {
    id: "Xenova/opus-mt-en-hi",
    revision: "7aad72006a1588a9c3485ed6203aed99eebbc872",
  },
  "hi-en": {
    id: "Xenova/opus-mt-hi-en",
    revision: "99853100ed9d932987a6816e8cf7b1b6742a6116",
  },
} as const;

type PackKey = keyof typeof languagePacks;
type LocalTranslator = { translate: (text: string) => Promise<string> };
type TranslationPipeline = (
  text: string,
  options: { max_new_tokens: number; num_beams: number },
) => Promise<Array<{ translation_text: string }>>;
type Runtime = {
  env: {
    allowLocalModels: boolean;
    backends: { onnx: { wasm: { numThreads: number; proxy: boolean } } };
  };
  pipeline: (
    task: "translation",
    model: string,
    options: { device: "wasm"; dtype: "q8"; revision: string },
  ) => Promise<TranslationPipeline>;
};

function isPackKey(key: string): key is PackKey {
  return Object.hasOwn(languagePacks, key);
}

export function supportsLocalTranslation(from: string, to: string) {
  return isPackKey(from + "-" + to);
}

async function install(key: PackKey): Promise<LocalTranslator> {
  const runtime: Runtime = await import(/* @vite-ignore */ runtimeUrl);
  runtime.env.allowLocalModels = false;
  // Works on pages without cross-origin isolation / SharedArrayBuffer.
  runtime.env.backends.onnx.wasm.numThreads = 1;
  const pack = languagePacks[key];
  const run = await runtime.pipeline("translation", pack.id, {
    device: "wasm",
    dtype: "q8",
    revision: pack.revision,
  });
  let previous: Promise<unknown> = Promise.resolve();
  return {
    translate(text) {
      const inference = previous.then(async () => {
        const [result] = await run(text, { max_new_tokens: 256, num_beams: 2 });
        if (!result?.translation_text.trim())
          throw Error("No translation returned.");
        return result.translation_text;
      });
      previous = inference.catch(() => {});
      return inference;
    },
  };
}

const installed = new Map<PackKey, Promise<LocalTranslator>>();

/** Call from an explicit download/enable action, never from a room poll. */
export async function loadLocalTranslator(from: string, to: string) {
  const key = from + "-" + to;
  if (typeof window === "undefined" || !isPackKey(key)) {
    throw Error("No language pack for this pair.");
  }
  let pending = installed.get(key);
  if (!pending) {
    pending = install(key).catch((error: unknown) => {
      installed.delete(key);
      throw error;
    });
    installed.set(key, pending);
  }
  return pending;
}
