import type { NextConfig } from "next";

const config: NextConfig = {
  // `"use cache"` with `cacheTag` (src/lib/tessera.ts): reads are cached under their surrogate keys.
  cacheComponents: true,
  partialPrefetching: true,
  // The workspace packages ship TypeScript source.
  transpilePackages: ["@tessera-cms/client", "@tessera-cms/core", "@tessera-cms/visual-editing"],
  redirects: async () => [{ source: "/", destination: "/en", permanent: false }],
};

export default config;
