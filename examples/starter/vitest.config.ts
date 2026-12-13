import { defineConfig } from "vitest/config";

// The starter's tests are pure TypeScript: no Vite app plugins.
export default defineConfig({
  test: { environment: "node", include: ["src/**/*.test.ts"] },
});
