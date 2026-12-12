// Builds the `tessera` command and the module that configs and migrations import. Dependencies
// stay imports (esbuild loads configs, typescript parses code for typegen); the private
// @tessera-cms/importers is bundled in.
import { buildPackage } from "../../scripts/build-package.mjs";

await buildPackage({
  entryPoints: { tessera: "src/bin.ts", index: "src/index.ts" },
  platform: "node",
  banner: "#!/usr/bin/env node",
});
