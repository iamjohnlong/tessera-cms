// Builds the package for npm (ES modules) and for a script tag (one self-starting file).
import { build } from "esbuild";

const common = { bundle: true, target: "es2022", logLevel: "warning", legalComments: "linked" };

await build({
  ...common,
  entryPoints: ["src/index.ts", "src/stega.ts", "src/protocol.ts"],
  outdir: "dist",
  format: "esm",
  platform: "neutral",
  splitting: true,
  external: ["@vercel/stega"],
});

// <script src=".../tessera-visual-editing.js" data-studio-origin="https://studio.example.com">
await build({
  ...common,
  entryPoints: ["src/script.ts"],
  outfile: "dist/tessera-visual-editing.js",
  format: "iife",
  platform: "browser",
  minify: true,
});
