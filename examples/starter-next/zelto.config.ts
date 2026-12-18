import { defineConfig } from "@zelto/cli";

// Only typegen's settings: the schema lives in the environment (the Studio manages it).
export default defineConfig({
  typegen: {
    documents: ["src/**/*.{ts,tsx}"],
    out: "src/lib/zelto.gen.ts",
  },
});
