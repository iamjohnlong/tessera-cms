// Builds the package for npm (ES modules and types) and for a script tag (one self-starting file).
import { build } from "esbuild";
import { buildPackage } from "../../scripts/build-package.mjs";

await buildPackage({ entryPoints: ["src/index.ts", "src/stega.ts", "src/protocol.ts"] });

// <script src=".../tessera-visual-editing.js" data-studio-origin="https://studio.example.com">
await build({
  entryPoints: ["src/script.ts"],
  outfile: "dist/tessera-visual-editing.js",
  bundle: true,
  format: "iife",
  platform: "browser",
  target: "es2022",
  minify: true,
  legalComments: "linked",
  logLevel: "warning",
});
