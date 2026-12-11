import { defineConfig } from "vitest/config";

// The Studio's tests are pure TypeScript (the i18n layer and its guardrails): no Vite app plugins.
export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
