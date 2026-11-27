import { build } from "vite";
import { fileURLToPath } from "node:url";
import "./prepare-voices.mjs";

const path = (relative) => fileURLToPath(new URL(relative, import.meta.url));
await build({
  configFile: false,
  root: path("../github-pages/"),
  publicDir: path("../public/"),
  base: "/vanii/",
  define: { __VANII_PAGES__: "true" },
  build: { outDir: path("../out/"), emptyOutDir: true, sourcemap: false },
});
