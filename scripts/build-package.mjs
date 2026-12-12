// The distributed build of an installable package (run from its folder by its build.mjs): ES
// modules bundled by esbuild, where every dependency and peer dependency stays an import and dev
// dependencies (private workspace packages such as @tessera-cms/core) are bundled in; then
// declarations from `tsconfig.build.json` into dist/types. Declarations of the bundled workspace
// packages are emitted into dist/types/_internal/<name>, and the .d.ts files import them by
// relative path, so the installed package doesn't need them. Relative imports get `.js`, so they
// resolve under moduleResolution node16/nodenext as well as bundler.
import { execFileSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { build } from "esbuild";

const SCOPE = "@tessera-cms/";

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
  const external = Object.keys({ ...pkg.dependencies, ...pkg.peerDependencies });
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
    external,
    legalComments: "linked",
    logLevel: "warning",
    ...(banner ? { banner: { js: banner } } : {}),
  });
  if (types) {
    execFileSync("tsc", ["-p", "tsconfig.build.json"], { stdio: "inherit" });
    emitInternalTypes("dist/types", new Set(external));
    addJsExtensions("dist/types");
  }
}

/**
 * Emits the declarations of every bundled workspace package the .d.ts files import into
 * `<dir>/_internal/<name>` (following their own imports of other bundled packages), then rewrites
 * those package specifiers to relative paths.
 */
function emitInternalTypes(dir, external) {
  const internalDir = join(dir, "_internal");
  const emitted = new Set();
  for (;;) {
    const pending = [...new Set(declarationFiles(dir).flatMap(scopedImports))].filter(
      (name) => !external.has(name) && !emitted.has(name),
    );
    if (pending.length === 0) break;
    for (const name of pending) {
      const local = join("node_modules", ...name.split("/"));
      if (!existsSync(local)) {
        throw new Error(`${name} is imported by the declarations but isn't a devDependency`);
      }
      const source = realpathSync(local);
      execFileSync(
        "tsc",
        [
          "-p",
          join(source, "tsconfig.build.json"),
          "--outDir",
          resolve(internalDir, internalName(name)),
        ],
        { stdio: "inherit" },
      );
      emitted.add(name);
    }
  }
  if (emitted.size === 0) return;
  for (const path of declarationFiles(dir)) {
    const source = readFileSync(path, "utf8");
    const rewritten = source.replace(SPECIFIER, (match, prefix, quote, specifier) => {
      if (!emitted.has(specifier)) return match;
      let target = relative(dirname(path), join(internalDir, internalName(specifier), "index"));
      target = target.split(sep).join("/");
      if (!target.startsWith(".")) target = `./${target}`;
      return `${prefix}${quote}${target}${quote}`;
    });
    if (rewritten !== source) writeFileSync(path, rewritten);
  }
}

/** `import … from "x"`, `export … from "x"` and `import("x")` in a declaration file. */
const SPECIFIER = /((?:from|import)\s*\(?\s*)(["'])([^"']+)\2/g;

function internalName(name) {
  return name.slice(SCOPE.length);
}

function scopedImports(path) {
  const names = [];
  for (const [, , , specifier] of readFileSync(path, "utf8").matchAll(SPECIFIER)) {
    if (!specifier.startsWith(SCOPE)) continue;
    const name = specifier.split("/").slice(0, 2).join("/");
    if (name !== specifier) {
      throw new Error(`${path}: subpath import ${specifier} of a bundled package isn't supported`);
    }
    names.push(name);
  }
  return names;
}

function declarationFiles(dir) {
  return readdirSync(dir, { withFileTypes: true, recursive: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".d.ts"))
    .map((entry) => join(entry.parentPath, entry.name));
}

/** `./client` → `./client.js` (or `./templates/index.js`) in every .d.ts under `dir`. */
function addJsExtensions(dir) {
  for (const path of declarationFiles(dir)) {
    const source = readFileSync(path, "utf8");
    const rewritten = source.replace(SPECIFIER, (match, prefix, quote, specifier) => {
      if (!specifier.startsWith("./") && !specifier.startsWith("../")) return match;
      if (specifier.endsWith(".js")) return match;
      const base = resolve(dirname(path), specifier);
      if (existsSync(`${base}.d.ts`)) return `${prefix}${quote}${specifier}.js${quote}`;
      if (existsSync(join(base, "index.d.ts"))) {
        return `${prefix}${quote}${specifier}/index.js${quote}`;
      }
      throw new Error(`${path}: cannot resolve ${specifier}`);
    });
    if (rewritten !== source) writeFileSync(path, rewritten);
  }
}
