import { defineConfig } from "tsup";

// Two outputs from one source:
//  1. ESM + .d.ts for the two entry points (`unda` and `unda/core`). Unminified
//     — consumers' bundlers minify.
//  2. A self-contained, minified IIFE global (`window.Unda`) for dropping into a
//     plain HTML file via <script>, no build step (acceptance criterion §14.3).
export default defineConfig([
  {
    entry: ["src/index.ts", "src/core.ts"],
    format: ["esm"],
    dts: true,
    clean: true,
    treeshake: true,
    sourcemap: true,
    target: "es2022",
  },
  {
    entry: { unda: "src/index.ts" },
    format: ["iife"],
    globalName: "Unda",
    minify: true,
    sourcemap: true,
    target: "es2022",
  },
]);
