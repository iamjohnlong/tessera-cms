// Bundles the `tessera` command into one file; esbuild stays a dependency, for loading configs,
// and so does typescript (typegen parses code with it), which is too big to bundle.
import { build } from "esbuild";

await build({
  entryPoints: ["src/bin.ts"],
  outfile: "dist/tessera.js",
  bundle: true,
  format: "esm",
  platform: "node",
  target: "node22",
  external: ["esbuild", "typescript"],
  banner: { js: "#!/usr/bin/env node" },
  logLevel: "warning",
});
