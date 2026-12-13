import viteSolid from "@solidjs/vite-plugin";
import tailwindcss from "@tailwindcss/vite";
import { tanstackStart } from "@tanstack/solid-start/plugin/vite";
import { nitro } from "nitro/vite";
import { defineConfig, loadEnv, type PluginOption } from "vite";
import {
  IMAGE_FORMATS,
  IMAGE_MINIMUM_CACHE_TTL,
  IMAGE_QUALITY,
  IMAGE_SIZES,
} from "./src/lib/image";

/**
 * Where Vercel Image Optimization may fetch images from: the Tessera deployment's hosts only. An
 * asset's `url` is on the HTTP actions host (`<deployment>.convex.site/assets/…`, also signed
 * URLs of private assets) and redirects to the file in Convex storage
 * (`<deployment>.convex.cloud/api/storage/…`). The HTTP actions URL is `TESSERA_URL` when set,
 * else derived from the Convex Cloud URL. Patterns are regular expressions (Build Output API).
 */
function remotePatterns(env: Record<string, string>) {
  if (!env.VITE_TESSERA_URL) {
    throw new Error("Set VITE_TESSERA_URL to build for Vercel (docs/STARTERS.md#deploy-to-vercel)");
  }
  const cloud = new URL(env.VITE_TESSERA_URL);
  const site = new URL(
    env.TESSERA_URL ?? env.VITE_TESSERA_URL.replace(/\.convex\.cloud\b/, ".convex.site"),
  );
  return [
    { url: site, pathname: "^/assets/.*$" },
    { url: cloud, pathname: "^/api/storage/.*$" },
  ].map(({ url, pathname }) => ({
    protocol: url.protocol === "http:" ? ("http" as const) : ("https" as const),
    hostname: `^${url.hostname.replaceAll(".", "\\.")}$`,
    port: url.port,
    pathname,
    host: url.hostname,
  }));
}

export default defineConfig(({ mode }) => {
  // Vercel sets VERCEL in its builds. Everywhere else the build stays a plain Vite build
  // (`dist/`, served by docker/serve.mjs) and images aren't routed through `/_vercel/image`.
  const env = loadEnv(mode, import.meta.dirname, "");
  const patterns = env.VERCEL ? remotePatterns(env) : [];
  // Vercel Image Optimization (Build Output API `images`): `/_vercel/image` resizes to these
  // widths at this quality only, as AVIF or WebP, for images from the deployment's hosts; the
  // site has no local images to optimize.
  const images = {
    sizes: [...IMAGE_SIZES],
    qualities: [IMAGE_QUALITY],
    formats: [...IMAGE_FORMATS],
    minimumCacheTTL: IMAGE_MINIMUM_CACHE_TTL,
    domains: [],
    remotePatterns: patterns.map(({ host: _, ...pattern }) => pattern),
    localPatterns: [],
  };
  const vercel: PluginOption = env.VERCEL
    ? nitro({
        preset: "vercel",
        vercel: { config: { version: 3, images } },
      })
    : null;
  return {
    server: { port: 3001 },
    resolve: { tsconfigPaths: true },
    // The workspace packages ship TypeScript source: compile them during server rendering
    // instead of letting Node load them as external modules.
    ssr: { noExternal: [/^@tessera-cms\//] },
    // Read by the `Image` component: empty off Vercel, so images keep their own URLs.
    define: {
      "import.meta.env.VERCEL_IMAGE_HOSTS": JSON.stringify(
        [...new Set(patterns.map((pattern) => pattern.host))].join(","),
      ),
    },
    // The Solid plugin must come after Start's (and Nitro's, which TanStack Start documents
    // between the two).
    plugins: [tailwindcss(), tanstackStart(), vercel, viteSolid({ ssr: true })],
  };
});
