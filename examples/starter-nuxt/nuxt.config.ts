import tailwindcss from "@tailwindcss/vite";

export default defineNuxtConfig({
  compatibilityDate: "2026-12-01",
  devServer: { port: 3008 },
  css: ["~/assets/app.css"],
  vite: { plugins: [tailwindcss()] },
  // The workspace packages ship TypeScript source.
  build: { transpile: ["@tessera-cms/client", "@tessera-cms/core", "@tessera-cms/visual-editing"] },
  // `/` is the default locale's home. Nitro's default target (es2019) predates the BigInt
  // literals in @tessera-cms/core.
  routeRules: { "/": { redirect: { to: "/en", statusCode: 307 } } },
  nitro: { esbuild: { options: { target: "es2022" } } },
  runtimeConfig: {
    // Server only; NUXT_TESSERA_URL and NUXT_TESSERA_TOKEN set them, else TESSERA_URL and
    // TESSERA_TOKEN are read when the server runs (server/utils/tessera.ts).
    tesseraUrl: "",
    tesseraToken: "",
    public: {
      // NUXT_PUBLIC_TESSERA_LIVE_URL and NUXT_PUBLIC_TESSERA_TOKEN: live updates in the browser.
      tesseraLiveUrl: "",
      tesseraToken: "",
    },
  },
});
