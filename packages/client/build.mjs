// Builds the package for npm: ES modules and types.
import { buildPackage } from "../../scripts/build-package.mjs";

await buildPackage({
  entryPoints: ["src/index.ts", "src/react.ts", "src/solid.ts", "src/vue.ts"],
});
