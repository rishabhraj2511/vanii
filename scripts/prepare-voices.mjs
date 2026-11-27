import { cp, mkdir, readdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const source = path.dirname(
  fileURLToPath(
    import.meta.resolve("@spelling-creator/spellophone/package.json"),
  ),
);
const dest = fileURLToPath(new URL("../public/voices/", import.meta.url));
for (const folder of ["dist", "wasm"])
  await mkdir(path.join(dest, folder), { recursive: true });
const entries = await readdir(path.join(source, "dist"));
for (const file of entries.filter((name) =>
  /^(?:browser|core-[\w-]+)\.js(?:\.map)?$/.test(name),
)) {
  await cp(path.join(source, "dist", file), path.join(dest, "dist", file));
}
for (const file of [
  "wasm/espeak-ng.js",
  "wasm/espeak-ng.wasm",
  "espeak-ng-data",
  "LICENSE",
]) {
  await cp(path.join(source, file), path.join(dest, file), { recursive: true });
}
await writeFile(
  path.join(dest, "SOURCE.txt"),
  "Spellophone 0.2.1 by Spelling Creator, eSpeak NG 1.52.0. GPL-3.0-or-later.\nLicense: ./LICENSE\nSource and build instructions: https://github.com/Spelling-Creator/spellophone\neSpeak NG source: https://github.com/espeak-ng/espeak-ng/tree/1.52.0\n",
);
