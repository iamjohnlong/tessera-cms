// Builds the Studio as a static site (dist/client, shell in index.html) for a Convex deployment.
// `npx convex deploy --cmd` runs it with the deployment's URLs set; it also works on its own:
//
//   VITE_CONVEX_URL=https://<name>.convex.cloud node scripts/deploy/build-studio.mjs
//
// Env: VITE_CONVEX_URL (required), VITE_CONVEX_SITE_URL (HTTP actions; derived for Convex Cloud).
import { spawnSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const repoRoot = fileURLToPath(new URL("../..", import.meta.url));
const clientDir = fileURLToPath(new URL("../../apps/studio/dist/client/", import.meta.url));

const convexUrl = process.env.VITE_CONVEX_URL;
if (!convexUrl) {
  console.error("build-studio: VITE_CONVEX_URL is not set (the Convex deployment URL).");
  process.exit(1);
}
// `convex deploy` sets the site URL too; Convex Cloud serves HTTP actions on `.convex.site`.
const siteUrl =
  process.env.VITE_CONVEX_SITE_URL ||
  (convexUrl.endsWith(".convex.cloud")
    ? convexUrl.replace(/\.convex\.cloud$/, ".convex.site")
    : "");
if (!siteUrl) {
  console.error("build-studio: set VITE_CONVEX_SITE_URL (the deployment's HTTP actions URL).");
  process.exit(1);
}

console.log(`build-studio: Studio for ${convexUrl} (HTTP actions ${siteUrl})`);
const build = spawnSync("pnpm", ["--filter", "@tessera-cms/studio", "build"], {
  cwd: repoRoot,
  stdio: "inherit",
  env: {
    ...process.env,
    STUDIO_STATIC: "1",
    VITE_CONVEX_URL: convexUrl,
    VITE_CONVEX_SITE_URL: siteUrl,
  },
});
if (build.status !== 0) process.exit(build.status ?? 1);
if (!existsSync(`${clientDir}index.html`)) {
  console.error("build-studio: the build wrote no dist/client/index.html (the SPA shell).");
  process.exit(1);
}

// Headers for hosts that read a `_headers` file (Netlify, Cloudflare); vercel.json has its own.
// No page may frame the Studio (docs/SECURITY.md "Framing"), and search engines don't index it
// ("Search engines"). Vite fingerprints everything under /assets; the hosts already revalidate
// the HTML shell.
writeFileSync(
  `${clientDir}_headers`,
  "/*\n  Content-Security-Policy: frame-ancestors 'none'\n  X-Frame-Options: DENY\n" +
    "  X-Robots-Tag: noindex, nofollow\n" +
    "/assets/*\n  Cache-Control: public, max-age=31536000, immutable\n",
);
console.log("build-studio: wrote apps/studio/dist/client");
