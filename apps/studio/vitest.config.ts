import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

// The Studio's tests are pure TypeScript (the i18n layer and its guardrails): no Vite app plugins.
export default defineConfig({
  resolve: { alias: { "~": fileURLToPath(new URL("./src", import.meta.url)) } },
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
