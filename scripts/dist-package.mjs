#!/usr/bin/env node
// Builds one installable package and writes its distributable copy: dist/, README, LICENSE and
// CHANGELOG, with a generated package.json that installs from git (no `workspace:` or `catalog:`
// specifiers, no scripts or devDependencies, exports pointing at dist/).
//
//   node scripts/dist-package.mjs <pkg> [--out <dir>]   # <pkg> is a folder in packages/, e.g. client
//
// The copy goes to <dir> (default: a temporary folder, printed). Anything in <dir> except `.git`
// is replaced. scripts/dist-branches.mjs commits these copies to the dist/<pkg> branches.
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");

/** The packages installable from this repository, by folder in packages/. */
export const DIST_PACKAGES = ["client", "management", "cli", "app-sdk", "visual-editing"];

/** Fields of the package's own package.json kept as they are. */
const KEPT_FIELDS = [
  "name",
  "version",
  "description",
  "license",
  "repository",
  "type",
  "sideEffects",
  "engines",
];

/** Files copied next to dist/ when the package has them. */
const DOC_FILES = ["README.md", "LICENSE", "CHANGELOG.md"];

/**
 * Builds packages/<pkg> and writes its distributable copy to `out`. Returns the generated
 * package.json.
 * @param {string} pkg
 * @param {string} out
 */
export function distPackage(pkg, out) {
  if (!DIST_PACKAGES.includes(pkg)) {
    throw new Error(`${pkg} isn't installable; expected one of ${DIST_PACKAGES.join(", ")}`);
  }
  const dir = join(ROOT, "packages", pkg);
  execFileSync("pnpm", ["run", "build"], { cwd: dir, stdio: "inherit" });

  const manifest = generateManifest(JSON.parse(readFileSync(join(dir, "package.json"), "utf8")));

  mkdirSync(out, { recursive: true });
  for (const entry of readdirSync(out)) {
    if (entry !== ".git") rmSync(join(out, entry), { recursive: true, force: true });
  }
  cpSync(join(dir, "dist"), join(out, "dist"), { recursive: true });
  for (const file of DOC_FILES) {
    if (existsSync(join(dir, file))) cpSync(join(dir, file), join(out, file));
  }
  writeFileSync(join(out, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  return manifest;
}

/** The installable package.json: see KEPT_FIELDS; scripts, devDependencies and files dropped. */
function generateManifest(source) {
  const catalogs = readCatalogs();
  /** @type {Record<string, unknown>} */
  const manifest = {};
  for (const field of KEPT_FIELDS) {
    if (source[field] !== undefined) manifest[field] = source[field];
  }
  if (!source.publishConfig?.exports)
    throw new Error(`${source.name}: publishConfig.exports is missing`);
  manifest.exports = source.publishConfig.exports;
  if (source.bin) manifest.bin = source.bin;
  for (const field of ["dependencies", "peerDependencies"]) {
    if (!source[field]) continue;
    manifest[field] = Object.fromEntries(
      Object.entries(source[field]).map(([name, spec]) => [
        name,
        resolveSpec(catalogs, name, spec),
      ]),
    );
  }
  if (source.peerDependenciesMeta) manifest.peerDependenciesMeta = source.peerDependenciesMeta;

  const leftover = JSON.stringify(manifest).match(/"(workspace|catalog):[^"]*"/);
  if (leftover) throw new Error(`${source.name}: unresolved specifier ${leftover[0]}`);
  return manifest;
}

function resolveSpec(catalogs, name, spec) {
  if (spec.startsWith("workspace:")) {
    throw new Error(
      `${name}: workspace dependencies can't be installed from git; bundle it as a devDependency`,
    );
  }
  if (!spec.startsWith("catalog:")) return spec;
  const catalog = spec.slice("catalog:".length) || "default";
  const version = catalogs[catalog]?.[name];
  if (!version) throw new Error(`${name}: not in the ${catalog} catalog of pnpm-workspace.yaml`);
  return version;
}

/**
 * The `catalog:` (as "default") and `catalogs:` sections of pnpm-workspace.yaml: flat
 * `name: version` maps, which is all the workspace uses.
 * @returns {Record<string, Record<string, string>>}
 */
function readCatalogs() {
  /** @type {Record<string, Record<string, string>>} */
  const catalogs = {};
  let section = "";
  let current = null;
  for (const raw of readFileSync(join(ROOT, "pnpm-workspace.yaml"), "utf8").split("\n")) {
    const line = raw.replace(/\s+#.*$/, "").replace(/^\s*#.*$/, "");
    if (!line.trim()) continue;
    const indent = line.length - line.trimStart().length;
    const match = line.trim().match(/^("?)([^"]+?)\1:\s*(.*)$/);
    if (!match) continue;
    const [, , key, value] = match;
    if (indent === 0) {
      section = key;
      current = null;
      if (section === "catalog") {
        current = {};
        catalogs.default = current;
      }
    } else if (section === "catalogs" && indent === 2) {
      current = {};
      catalogs[key] = current;
    } else if (current && value) {
      current[key] = value.replace(/^(["'])(.*)\1$/, "$2");
    }
  }
  return catalogs;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { out: { type: "string" } },
  });
  const [pkg] = positionals;
  if (!pkg || positionals.length > 1) {
    console.error("usage: node scripts/dist-package.mjs <pkg> [--out <dir>]");
    process.exit(1);
  }
  const out = resolve(values.out ?? mkdtempSync(join(tmpdir(), `tessera-${pkg}-`)));
  const manifest = distPackage(pkg, out);
  console.log(`${manifest.name}@${manifest.version} → ${out}`);
}
