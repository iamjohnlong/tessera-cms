#!/usr/bin/env node
// Commits every installable package's distributable copy (scripts/dist-package.mjs) to its
// branch dist/<pkg> on <remote>, and tags it <pkg>-v<version> when that tag doesn't exist yet.
// A package whose copy hasn't changed gets no commit. Run by .github/workflows/dist.yml on main.
//
//   node scripts/dist-branches.mjs --remote <name-or-url>
//
// Each copy is built in a temporary `git worktree` (detached, so no local branch is touched),
// committed on top of the remote branch, and pushed; tags point at those commits and never move.
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { DIST_PACKAGES, distPackage, ROOT } from "./dist-package.mjs";

const { values } = parseArgs({ options: { remote: { type: "string" } } });
const remote = values.remote;
if (!remote) {
  console.error("usage: node scripts/dist-branches.mjs --remote <name-or-url>");
  process.exit(1);
}

/** @param {string[]} args @param {string} [cwd] */
function git(args, cwd = ROOT) {
  return execFileSync("git", args, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
  }).trim();
}

/** Whether `ref` (refs/heads/… or refs/tags/…) exists on the remote. */
function remoteHas(ref) {
  return git(["ls-remote", remote, ref]) !== "";
}

const source = git(["rev-parse", "--short", "HEAD"]);

for (const pkg of DIST_PACKAGES) {
  const branch = `refs/heads/dist/${pkg}`;
  const fetched = `refs/tessera-dist/${pkg}`;
  const parent = remoteHas(branch) ? fetchBranch(branch, fetched) : null;
  const dir = mkdtempSync(join(tmpdir(), `tessera-dist-${pkg}-`));
  git(["worktree", "add", "--detach", "--no-checkout", dir, parent ?? "HEAD"]);
  try {
    const manifest = distPackage(pkg, dir);
    // The commit's tree is exactly the copy: start from an empty index; --force, so no ignore
    // rule (the repository's `dist`, a global excludes file) drops a file.
    git(["read-tree", "--empty"], dir);
    git(["add", "--all", "--force", "."], dir);
    const tree = git(["write-tree"], dir);
    let commit = parent;
    if (parent && git(["rev-parse", `${parent}^{tree}`]) === tree) {
      console.log(`${branch}: unchanged`);
    } else {
      const message = `${manifest.name}@${manifest.version} from ${source}`;
      commit = git(["commit-tree", tree, ...(parent ? ["-p", parent] : []), "-m", message], dir);
      git(["push", remote, `${commit}:${branch}`]);
      console.log(`${branch}: ${message}`);
    }
    const tag = `refs/tags/${pkg}-v${manifest.version}`;
    if (remoteHas(tag)) {
      console.log(`${tag}: exists`);
    } else {
      git(["push", remote, `${commit}:${tag}`]);
      console.log(`${tag}: created`);
    }
  } finally {
    git(["worktree", "remove", "--force", dir]);
    rmSync(dir, { recursive: true, force: true });
    if (parent) git(["update-ref", "-d", fetched]);
  }
}

/** Fetches the remote branch into a private ref and returns its commit. */
function fetchBranch(branch, ref) {
  git(["fetch", "--quiet", "--no-tags", remote, `+${branch}:${ref}`]);
  return git(["rev-parse", ref]);
}
