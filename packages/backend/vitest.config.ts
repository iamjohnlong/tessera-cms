import wasmModule from "vite-plugin-wasm-module";
import { defineConfig } from "vitest/config";

export default defineConfig({
  // Loads `.wasm` imports as a `WebAssembly.Module`, as the Convex bundler does.
  plugins: [wasmModule()],
  test: {
    environment: "edge-runtime",
    // The files run in parallel and many tests sign up with Argon2id or run the sandbox, so a
    // loaded machine pushes slow-but-correct tests past the 5 s default.
    testTimeout: 30_000,
    // A stand-in `Convex` global for the Geospatial component's client (test/convexGlobal.ts),
    // and the guarded fetch's network half routed to the stubbed global fetch (test/outbound.ts).
    setupFiles: ["./test/convexGlobal.ts", "./test/outbound.ts"],
    // `password-hash-wasm` (Convex Auth's Argon2id) and QuickJS (the custom validators' sandbox,
    // lib/sandbox.ts) are inlined so the plugin handles their `.wasm`.
    server: {
      deps: {
        inline: [
          "convex-test",
          "password-hash-wasm",
          "@jitl/quickjs-ng-wasmfile-release-sync",
          "quickjs-emscripten-core",
        ],
      },
    },
    // Convex Auth uses the deployment URL as the issuer of the tokens it signs.
    env: {
      CONVEX_CLOUD_URL: "https://tessera-test.convex.cloud",
      CONVEX_SITE_URL: "https://tessera-test.convex.site",
    },
  },
});
