import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyOps, type SchemaSnapshot } from "@tessera-cms/core";
import { afterEach, describe, expect, it } from "vitest";
import { blogSnapshot, field } from "../../core/src/__fixtures__/blog";
import { printConfig } from "./codegen";
import { ConfigError, type ModelInput, migrationValuesOf, resolveConfig } from "./config";
import { loadConfig } from "./load";
import { planSchema } from "./plan";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

/** The models of the config `tessera pull` writes for `snapshot`, loaded the way the CLI does. */
async function pulled(snapshot: SchemaSnapshot) {
  const folder = await mkdtemp(join(tmpdir(), "tessera-cli-"));
  folders.push(folder);
  const path = join(folder, "tessera.config.ts");
  await writeFile(path, printConfig(snapshot));
  const { models, enumerations } = await loadConfig(path);
  if (!models) throw new Error("the config has no models");
  return { models, enumerations };
}

/**
 * Schema as code for the field settings of docs/SCHEMA.md: slug templates by apiId, JSON
 * Schemas as objects, code languages, asset rules, AI instructions, deprecation and migration
 * values.
 */

/** The blog with a templated slug, a JSON Schema, a code field, asset rules and deprecation. */
const live: SchemaSnapshot = applyOps(blogSnapshot, [
  {
    op: "addField",
    modelId: "mdl_post",
    field: field({
      id: "fld_post_path",
      apiId: "path",
      type: "slug",
      placeholder: "set from the author and title",
      aiInstructions: "Never write this",
      config: { slugTemplate: "{fld_post_author.fld_author_name}/{fld_post_title}" },
    }),
  },
  {
    op: "addField",
    modelId: "mdl_post",
    field: field({
      id: "fld_post_meta",
      apiId: "meta",
      type: "json",
      // Formatting from the Studio: pull and plan must not see a change.
      config: { jsonSchema: '{\n  "type": "object"\n}' },
    }),
  },
  {
    op: "addField",
    modelId: "mdl_post",
    field: field({
      id: "fld_post_code",
      apiId: "snippet",
      type: "code",
      deprecated: true,
      deprecationReason: "Use body",
      config: { codeLanguage: "python" },
    }),
  },
  {
    op: "addField",
    modelId: "mdl_post",
    field: field({
      id: "fld_post_cover",
      apiId: "cover",
      type: "asset",
      config: { assetRules: { maxBytes: 1000, aspectRatio: "16:9" } },
    }),
  },
]);

const post = (models: ModelInput[]) => {
  const found = models.find((model) => model.apiId === "Post");
  if (!found) throw new Error("no Post");
  return found;
};

describe("field settings as code", () => {
  it("pull writes them by apiId, and plan sees no change", async () => {
    const source = printConfig(live);
    expect(source).toContain('slugTemplate: "{author.name}/{title}"');
    expect(source).toContain('jsonSchema: { type: "object" }');
    expect(source).toContain('codeLanguage: "python"');
    expect(source).toContain('deprecationReason: "Use body"');
    const config = await pulled(live);
    expect(resolveConfig(config, live)).toEqual(live);
    expect(planSchema(live, resolveConfig(config, live)).ops).toEqual([]);
  });

  it("names a slug template field that doesn't exist", async () => {
    const config = await pulled(live);
    const { models } = config;
    const path = post(models).fields.find((input) => input.apiId === "path");
    if (path) path.slugTemplate = "{author.nickname}";
    expect(() => resolveConfig(config, live)).toThrow(
      new ConfigError(
        "Post.path.slugTemplate",
        "{author.nickname} names a field that doesn't exist in Author",
      ),
    );
  });

  it("plans a migration value with the op that makes a field required", async () => {
    const config = await pulled(live);
    const { models } = config;
    const rating = post(models).fields.find((input) => input.apiId === "rating");
    if (rating) Object.assign(rating, { required: true, migrationValue: 3 });
    const desired = resolveConfig(config, live);
    // The value isn't schema: the desired snapshot doesn't hold it, the plan's op does.
    expect(planSchema(live, desired, migrationValuesOf({ models }, desired)).ops).toEqual([
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_rating",
        patch: { required: true },
        migrationValue: 3,
      },
    ]);
  });
});
