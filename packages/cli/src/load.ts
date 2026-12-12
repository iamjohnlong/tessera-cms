import { build } from "esbuild";
import type { TesseraConfig } from "./config";
import type { Migration } from "./migrationSdk";

/**
 * The module that `@tessera-cms/cli` resolves to while loading a config or a migration: the define
 * functions are identities, so a file loads without the package being resolvable from its folder.
 */
const DSL_MODULE = `
export const defineConfig = (config) => config;
export const defineModel = (model) => model;
export const defineField = (field) => field;
export const defineGroup = (group) => group;
export const defineEnumeration = (enumeration) => enumeration;
export const defineTaxonomy = (taxonomy) => taxonomy;
export const defineMigration = (migration) => migration;
`;

/** Bundles a TypeScript (or JavaScript) module with esbuild, imports it, and returns its default. */
async function importDefault(path: string): Promise<unknown> {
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
          plugin.onResolve({ filter: /^@tessera-cms\/cli$/ }, () => ({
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
  // The user's file, bundled just now: a module only known at runtime, so imported dynamically.
  const module: { default?: unknown } = await import(
    `data:text/javascript;base64,${Buffer.from(code).toString("base64")}`
  );
  return module.default;
}

/** Loads `tessera.config.ts` (or .js). */
export async function loadConfig(path: string): Promise<TesseraConfig> {
  const config = await importDefault(path);
  if (
    typeof config !== "object" ||
    config === null ||
    ("models" in config && !Array.isArray(config.models))
  ) {
    throw new Error(`${path} must \`export default defineConfig({ models: [...], ... })\``);
  }
  if ("taxonomies" in config && !Array.isArray(config.taxonomies)) {
    throw new Error(`${path}: \`taxonomies\` must be a list of defineTaxonomy({ apiId, ... })`);
  }
  return config as TesseraConfig;
}

/** Loads a migration file. */
export async function loadMigration(path: string): Promise<Migration> {
  const migration = await importDefault(path);
  if (
    typeof migration !== "object" ||
    migration === null ||
    !(
      ("transform" in migration &&
        typeof migration.transform === "function" &&
        "model" in migration &&
        typeof migration.model === "string") ||
      ("run" in migration && typeof migration.run === "function")
    )
  ) {
    throw new Error(
      `${path} must \`export default defineMigration({ model, transform })\` or \`defineMigration({ run })\``,
    );
  }
  return migration as Migration;
}
