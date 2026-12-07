import { fileURLToPath } from "node:url";
import viteSolid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "vite";
import { tesseraDocs } from "./docsPlugin.ts";

// DOCS_BASE: path the site is served under (e.g. /tessera/ on GitHub Pages).
// DOCS_SITE_URL: public origin, so llms.txt links are absolute.
// DOCS_REPO_URL: e.g. https://github.com/<org>/tessera/blob/main, for links to source files.
export default defineConfig({
  base: process.env.DOCS_BASE ?? "/",
  server: { port: 3002 },
  preview: { port: 3002 },
  plugins: [
    tailwindcss(),
    tesseraDocs({
      root: fileURLToPath(new URL("../..", import.meta.url)),
      repoUrl: process.env.DOCS_REPO_URL,
      siteUrl: process.env.DOCS_SITE_URL,
    }),
    viteSolid(),
  ],
});
