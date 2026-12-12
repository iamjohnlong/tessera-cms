// Builds the package for npm (ES modules and types) and for a script tag (one file exposing
// `TesseraApp`).
import { build } from "esbuild";
import { buildPackage } from "../../scripts/build-package.mjs";

await buildPackage({
  entryPoints: [
    "src/index.ts",
    "src/protocol.ts",
    "src/manifest.ts",
    "src/host.ts",
    "src/react.ts",
    "src/solid.ts",
  ],
});

// <script src=".../tessera-app-sdk.js"></script> then `await TesseraApp.connect()`
await build({
  entryPoints: ["src/script.ts"],
  outfile: "dist/tessera-app-sdk.js",
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "linked",
  logLevel: "warning",
});
