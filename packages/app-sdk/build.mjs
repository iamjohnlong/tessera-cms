// Builds the package for npm (ES modules) and for a script tag (one file exposing `TesseraApp`).
import { build } from "esbuild";

const common = { bundle: true, target: "es2022", logLevel: "warning", legalComments: "linked" };

await build({
  ...common,
  entryPoints: [
    "src/index.ts",
    "src/protocol.ts",
    "src/manifest.ts",
    "src/host.ts",
    "src/react.ts",
    "src/solid.ts",
  ],
  outdir: "dist",
  format: "esm",
  platform: "neutral",
  splitting: true,
  external: ["react", "solid-js"],
});

// <script src=".../tessera-app-sdk.js"></script> then `await TesseraApp.connect()`
await build({
  ...common,
  entryPoints: ["src/script.ts"],
  outfile: "dist/tessera-app-sdk.js",
  format: "iife",
  platform: "browser",
  minify: true,
});
