import { build } from "esbuild";
import type { TesseraConfig } from "./config";

/**
 * The config module that `@tessera/cli` resolves to while loading: the define functions are
 * identities, so a config loads without the package being resolvable from its folder.
 */
const DSL_MODULE = `
export const defineConfig = (config) => config;
export const defineModel = (model) => model;
export const defineField = (field) => field;
export const defineGroup = (group) => group;
export const defineEnumeration = (enumeration) => enumeration;
`;

/** Loads `tessera.config.ts` (or .js): bundles it with esbuild and imports the result. */
export async function loadConfig(path: string): Promise<TesseraConfig> {
  const result = await build({
    entryPoints: [path],
    bundle: true,
    format: "esm",
    platform: "node",
    write: false,
    logLevel: "silent",
    plugins: [
      {
        name: "tessera-dsl",
        setup(plugin) {
          plugin.onResolve({ filter: /^@tessera\/cli$/ }, () => ({
            path: "dsl",
            namespace: "tessera",
          }));
          plugin.onLoad({ filter: /.*/, namespace: "tessera" }, () => ({
            contents: DSL_MODULE,
            loader: "js",
          }));
        },
      },
    ],
  });
  const code = result.outputFiles[0]?.text ?? "";
  // The user's config, bundled just now: a module only known at runtime, so imported dynamically.
  const module: { default?: unknown } = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );
  const config = module.default;
  if (
    typeof config !== "object" ||
    config === null ||
    !("models" in config) ||
    !Array.isArray(config.models)
  ) {
    throw new Error(`${path} must \`export default defineConfig({ models: [...] })\``);
  }
  return config as TesseraConfig;
}
