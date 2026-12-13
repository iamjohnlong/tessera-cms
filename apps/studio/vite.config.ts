import { fileURLToPath } from "node:url";
import viteSolid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { defineConfig, loadEnv, type Plugin } from "vite";

/**
 * No page may frame the Studio (docs/SECURITY.md "Framing"), and search engines don't index it
 * (docs/SECURITY.md "Search engines"); docker/serve.mjs and the static hosts send the same
 * headers. A middleware, because `server.headers` skips the responses Start's SSR handler writes.
 */
const STUDIO_HEADERS = {
  "Content-Security-Policy": "frame-ancestors 'none'",
  "X-Frame-Options": "DENY",
  "X-Robots-Tag": "noindex, nofollow",
};
const studioHeaders: Plugin = {
  name: "tessera-studio-headers",
  configureServer(server) {
    server.middlewares.use((_req, res, next) => {
      for (const [name, value] of Object.entries(STUDIO_HEADERS)) res.setHeader(name, value);
      next();
    });
  },
  configurePreviewServer(server) {
    server.middlewares.use((_req, res, next) => {
      for (const [name, value] of Object.entries(STUDIO_HEADERS)) res.setHeader(name, value);
      next();
    });
  },
};

export default defineConfig(({ mode }) => {
  // `convex dev` writes the deployment URL to the backend's .env.local; reuse it unless set here.
  const backendDir = fileURLToPath(new URL("../../packages/backend", import.meta.url));
  const backendEnv = loadEnv(mode, backendDir, "");
  const convexUrl =
    process.env.VITE_CONVEX_URL ?? backendEnv.VITE_CONVEX_URL ?? backendEnv.CONVEX_URL;
  // HTTP actions (the Content APIs) are served from the deployment's site URL.
  const siteUrl =
    process.env.VITE_CONVEX_SITE_URL ??
    backendEnv.VITE_CONVEX_SITE_URL ??
    backendEnv.CONVEX_SITE_URL;

  // `STUDIO_STATIC=1` builds a static site for any host (scripts/deploy, docs/DEPLOY.md):
  // Start prerenders the document shell to dist/client/index.html, and every route renders
  // in the browser (they are all `ssr: false`). Without it, dist/server serves the shell
  // (docker/serve.mjs).
  const staticBuild = process.env.STUDIO_STATIC === "1";

  return {
    server: { port: 3000 },
    resolve: { tsconfigPaths: true },
    define: {
      ...(convexUrl ? { "import.meta.env.VITE_CONVEX_URL": JSON.stringify(convexUrl) } : {}),
      ...(siteUrl ? { "import.meta.env.VITE_CONVEX_SITE_URL": JSON.stringify(siteUrl) } : {}),
    },
    // ui-sdk's components and any core entry the app imports must share one copy of the core.
    optimizeDeps: { exclude: ["@ui-sdk/core"] },
    // The Solid plugin must come after Start's.
    plugins: [
      studioHeaders,
      tailwindcss(),
      tanstackStart(
        staticBuild ? { spa: { enabled: true, prerender: { outputPath: "/index" } } } : {},
      ),
      viteSolid({ ssr: true }),
    ],
  };
});
