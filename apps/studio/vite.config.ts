import { fileURLToPath } from "node:url";
import viteSolid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { defineConfig, loadEnv } from "vite";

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
    plugins: [tailwindcss(), tanstackStart(), viteSolid({ ssr: true })],
  };
});
