// The npm build of a published package (run from its folder by its build.mjs): ES modules
// bundled by esbuild, where every dependency and peer dependency stays an import and dev
// dependencies (private workspace packages) are bundled in; then declarations from
// `tsconfig.build.json` into dist/types, with `.js` added to their relative imports so they
// resolve under moduleResolution node16/nodenext as well as bundler.
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { build } from "esbuild";

/**
 * @param {{
 *   entryPoints: string[] | Record<string, string>;
 *   platform?: "neutral" | "node" | "browser";
 *   banner?: string;
 *   types?: boolean;
 * }} options
 */
export async function buildPackage({ entryPoints, platform = "neutral", banner, types = true }) {
  const pkg = JSON.parse(readFileSync("package.json", "utf8"));
  rmSync("dist", { recursive: true, force: true });
  await build({
    entryPoints,
    outdir: "dist",
    bundle: true,
    splitting: true,
    format: "esm",
    platform,
    target: platform === "node" ? "node22" : "es2022",
    // A package name also covers its subpaths (`convex` covers `convex/browser`).
    external: Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies }),
    legalComments: "linked",
    logLevel: "warning",
    ...(banner ? { banner: { js: banner } } : {}),
  });
  if (types) {
    execFileSync("tsc", ["-p", "tsconfig.build.json"], { stdio: "inherit" });
    addJsExtensions("dist/types");
  }
}

/** `./client` → `./client.js` (or `./templates/index.js`) in every .d.ts under `dir`. */
function addJsExtensions(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile() || !entry.name.endsWith(".d.ts")) continue;
    const path = join(entry.parentPath, entry.name);
    const source = readFileSync(path, "utf8");
    const rewritten = source.replace(
      /((?:from|import)\s*\(?\s*)(["'])(\.\.?\/[^"']*)\2/g,
      (match, prefix, quote, specifier) => {
        if (specifier.endsWith(".js")) return match;
        const base = resolve(dirname(path), specifier);
        if (existsSync(`${base}.d.ts`)) return `${prefix}${quote}${specifier}.js${quote}`;
        if (existsSync(join(base, "index.d.ts"))) {
          return `${prefix}${quote}${specifier}/index.js${quote}`;
        }
        throw new Error(`${path}: cannot resolve ${specifier}`);
      },
    );
    if (rewritten !== source) writeFileSync(path, rewritten);
  }
}
