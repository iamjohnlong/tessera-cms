import wasmModule from "vite-plugin-wasm-module";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Loads `.wasm` imports as a `WebAssembly.Module`, as the Convex bundler does.
  plugins: [wasmModule()],
  test: {
    environment: "edge-runtime",
    // `password-hash-wasm` (Convex Auth's Argon2id) is inlined so the plugin handles its `.wasm`.
    server: { deps: { inline: ["convex-test", "password-hash-wasm"] } },
    // Convex Auth uses the deployment URL as the issuer of the tokens it signs.
    env: {
      CONVEX_CLOUD_URL: "https://tessera-test.convex.cloud",
      CONVEX_SITE_URL: "https://tessera-test.convex.site",
    },
  },
});
