import { defineConfig } from "@tessera-cms/cli";

// Only typegen's settings: the schema lives in the environment (the Studio manages it).
export default defineConfig({
  typegen: {
    documents: ["shared/**/*.ts"],
    out: "shared/tessera.gen.ts",
  },
});
