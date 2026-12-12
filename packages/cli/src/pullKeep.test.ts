import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { blogSnapshot } from "../../core/src/__fixtures__/blog";
import { printConfig } from "./codegen";
import { loadConfig } from "./load";
import { keptConfig } from "./pullKeep";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

/** Loads `source` as a config file, the way the CLI does. */
async function load(source: string) {
  const folder = await mkdtemp(join(tmpdir(), "tessera-pull-"));
  folders.push(folder);
  const path = join(folder, "tessera.config.ts");
  await writeFile(path, source);
  return await loadConfig(path);
}

const SCHEMA = ["models", "enumerations", "taxonomies"];
const SETTINGS = ["locales", "stages", "roles", "webhooks", "workflows", "previewUrls"];

const EXISTING = `// Schema and settings as code: \`tessera plan\` shows what \`tessera apply\` would change.
import { defineConfig, defineModel } from "@tessera-cms/cli";

/** Shared with the site's build. */
const scalars = { Json: "unknown" };

export default defineConfig({
  models: [defineModel({ apiId: "Old", fields: [] })],
  locales: { defaultLocale: "en", locales: [{ code: "en" }] },
  // Types for the site.
  typegen: {
    documents: ["src/**/*.ts"],
    scalars,
  },
  prune: { webhooks: true },
});
`;

describe("pull --force", () => {
  it("rewrites the schema and settings and keeps every other section as written", async () => {
    const kept = await keptConfig("tessera.config.ts", EXISTING, new Set([...SCHEMA, ...SETTINGS]));
    const written = printConfig(blogSnapshot, {}, kept);
    expect(written).toContain(
      '  // Types for the site.\n  typegen: {\n    documents: ["src/**/*.ts"],\n    scalars,\n  },',
    );
    expect(written).toContain(
      '/** Shared with the site\'s build. */\nconst scalars = { Json: "unknown" };',
    );
    expect(written).toContain('import { defineModel } from "@tessera-cms/cli";');
    expect(written).not.toContain('"Old"');
    expect(written).not.toContain("locales:");
    const config = await load(written);
    expect(config.typegen).toEqual({ documents: ["src/**/*.ts"], scalars: { Json: "unknown" } });
    expect(config.prune).toEqual({ webhooks: true });
    expect(config.models?.map((model) => model.apiId)).toEqual(
      blogSnapshot.models.map((model) => model.apiId),
    );
    // Pulling again over the result keeps the same sections, once.
    const again = printConfig(
      blogSnapshot,
      {},
      await keptConfig("tessera.config.ts", written, new Set([...SCHEMA, ...SETTINGS])),
    );
    expect(again).toBe(written);
  });

  it("keeps settings sections it didn't read (a token without settings:read)", async () => {
    const kept = await keptConfig("tessera.config.ts", EXISTING, new Set(SCHEMA));
    const config = await load(printConfig(blogSnapshot, {}, kept));
    expect(config.locales).toEqual({ defaultLocale: "en", locales: [{ code: "en" }] });
    expect(config.typegen?.documents).toEqual(["src/**/*.ts"]);
  });

  it("finds a config exported through a variable, and refuses a file it can't read", async () => {
    const kept = await keptConfig(
      "tessera.config.ts",
      `import { defineConfig } from "@tessera-cms/cli";\nconst config = defineConfig({ models: [], typegen: { out: "types.ts" } });\nexport default config;\n`,
      new Set(SCHEMA),
    );
    expect(kept).toEqual({ statements: [], properties: ['typegen: { out: "types.ts" }'] });
    await expect(
      keptConfig("tessera.config.ts", "export default makeConfig();\n", new Set(SCHEMA)),
    ).rejects.toThrow(/doesn't `export default defineConfig/);
  });
});
