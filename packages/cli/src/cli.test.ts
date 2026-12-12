import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyOps, describeOp, EMPTY_SNAPSHOT, type SchemaSnapshot } from "@tessera-cms/core";
import { afterEach, describe, expect, it } from "vitest";
import { blogSnapshot } from "../../core/src/__fixtures__/blog";
import { printConfig } from "./codegen";
import { ConfigError, resolveConfig, type SchemaConfig, type TesseraConfig } from "./config";
import { loadConfig } from "./load";
import { planSchema } from "./plan";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

/** A config that describes a schema. */
type SchemaFile = TesseraConfig & SchemaConfig;

/** Writes `source` as a config file in a fresh folder and loads it the way the CLI does. */
async function loadAny(source: string): Promise<TesseraConfig> {
  const folder = await mkdtemp(join(tmpdir(), "tessera-cli-"));
  folders.push(folder);
  const path = join(folder, "tessera.config.ts");
  await writeFile(path, source);
  return await loadConfig(path);
}

async function load(source: string): Promise<SchemaFile> {
  const config = await loadAny(source);
  const { models } = config;
  if (!models) throw new Error("the config has no models");
  return { ...config, models };
}

/** The config with every id removed, as someone might write it by hand. */
function withoutIds<T extends TesseraConfig>(config: T): T {
  return JSON.parse(JSON.stringify(config, (key, value) => (key === "id" ? undefined : value)));
}

describe("schema as code", () => {
  it("pulls a config that describes the schema exactly", async () => {
    const config = await load(printConfig(blogSnapshot));
    expect(resolveConfig(config, blogSnapshot)).toEqual(blogSnapshot);
    // The ids are in the file, so it describes the same schema anywhere.
    expect(resolveConfig(config, EMPTY_SNAPSHOT)).toEqual(blogSnapshot);
    expect(planSchema(blogSnapshot, resolveConfig(config, blogSnapshot)).ops).toEqual([]);
  });

  it("matches elements written without ids to the live schema by apiId", async () => {
    const config = withoutIds(await load(printConfig(blogSnapshot)));
    expect(resolveConfig(config, blogSnapshot)).toEqual(blogSnapshot);
    // Against an empty schema, the same config creates everything, with fresh ids.
    const created = resolveConfig(config, EMPTY_SNAPSHOT);
    expect(created.models.map((model) => model.apiId)).toEqual(
      blogSnapshot.models.map((model) => model.apiId),
    );
    expect(planSchema(EMPTY_SNAPSHOT, created).destructive).toEqual([]);
  });

  it("plans an apiId change in code as a rename, which keeps content", async () => {
    const source = printConfig(blogSnapshot).replace('apiId: "rating"', 'apiId: "score"');
    const desired = resolveConfig(await load(source), blogSnapshot);
    const plan = planSchema(blogSnapshot, desired);
    expect(plan.ops).toEqual([
      expect.objectContaining({ op: "updateField", patch: { apiId: "score" } }),
    ]);
    expect(plan.destructive).toEqual([]);
    expect(describeOp(plan.ops[0] as never, blogSnapshot, desired)).toBe(
      '~ field Post.rating: apiId "rating" → "score"',
    );
  });

  it("flags removed fields and models as destructive", async () => {
    const config = await load(printConfig(blogSnapshot));
    const post = config.models.find((model) => model.apiId === "Post");
    if (!post) throw new Error("no Post");
    post.fields = post.fields.filter((field) => field.apiId !== "rating");
    config.models = config.models.filter((model) => model.apiId !== "Author");
    // Post references Author, so dropping Author alone is an invalid config.
    expect(() => resolveConfig(config, blogSnapshot)).toThrow(ConfigError);

    const kept: SchemaFile = await load(printConfig(blogSnapshot));
    const keptPost = kept.models.find((model) => model.apiId === "Post");
    if (!keptPost) throw new Error("no Post");
    keptPost.fields = keptPost.fields.filter((field) => field.apiId !== "rating");
    const desired: SchemaSnapshot = resolveConfig(kept, blogSnapshot);
    const plan = planSchema(blogSnapshot, desired);
    expect(plan.destructive).toHaveLength(1);
    expect(plan.ops.map((op) => describeOp(op, blogSnapshot, desired))).toEqual([
      "- field Post.rating (deletes its values)",
    ]);
  });

  it("refuses a config that names a field twice", async () => {
    const config = await load(printConfig(blogSnapshot));
    const author = config.models.find((model) => model.apiId === "Author");
    if (!author) throw new Error("no Author");
    author.fields = [{ apiId: "email", type: "email" }, ...author.fields];
    expect(() => resolveConfig(config, blogSnapshot)).toThrow(
      'Author.fields: apiId "email" appears more than once',
    );
  });

  it("names what a config refers to but doesn't have", () => {
    expect(() =>
      resolveConfig(
        {
          models: [
            {
              apiId: "Post",
              fields: [{ apiId: "category", type: "enum", enumeration: "Category" }],
            },
          ],
        },
        EMPTY_SNAPSHOT,
      ),
    ).toThrow('Post.category: no enumeration "Category" in the config');
  });

  it("pulls, plans and applies field groups named by apiId", async () => {
    const grouped = await load(`
      import { defineConfig, defineField, defineGroup, defineModel } from "@tessera-cms/cli";
      export default defineConfig({
        models: [
          defineModel({
            apiId: "Page",
            groups: [
              defineGroup({ apiId: "seo", displayName: "SEO", kind: "tab" }),
              defineGroup({ apiId: "details", kind: "section", collapsed: true }),
            ],
            fields: [
              defineField({ apiId: "title", type: "string" }),
              defineField({ apiId: "metaTitle", type: "string", group: "seo" }),
              defineField({ apiId: "rating", type: "int", group: "details" }),
            ],
          }),
        ],
      });
    `);
    const created = resolveConfig(grouped, EMPTY_SNAPSHOT);
    const page = created.models[0];
    expect(page?.groups).toEqual([
      expect.objectContaining({ apiId: "seo", displayName: "SEO", kind: "tab" }),
      expect.objectContaining({ apiId: "details", displayName: "Details", collapsed: true }),
    ]);
    expect(page?.fields.find((f) => f.apiId === "rating")?.groupId).toBe(page?.groups?.[1]?.id);

    // Pulling writes the groups back, so the pulled config plans no changes.
    const pulled = await load(printConfig(created));
    expect(planSchema(created, resolveConfig(pulled, created)).ops).toEqual([]);

    // Ungrouping a field and dropping a group in code are plain, non-destructive changes.
    const edited = withoutIds(pulled);
    const editedPage = edited.models[0];
    if (!editedPage) throw new Error("no Page");
    editedPage.groups = editedPage.groups?.filter((group) => group.apiId !== "details");
    editedPage.fields = editedPage.fields.map(({ group, ...field }) =>
      group === "details" ? field : { ...field, group },
    );
    const desired = resolveConfig(edited, created);
    const plan = planSchema(created, desired);
    expect(plan.ops.map((op) => describeOp(op, created, desired))).toEqual([
      "- group Page.details (ungroups its fields)",
    ]);
    expect(plan.destructive).toEqual([]);
  });

  it("names a group a field refers to but the model doesn't have", () => {
    expect(() =>
      resolveConfig(
        { models: [{ apiId: "Post", fields: [{ apiId: "title", type: "string", group: "seo" }] }] },
        EMPTY_SNAPSHOT,
      ),
    ).toThrow('Post.title: no group "seo" in Post');
  });

  it("pulls, plans and applies taxonomies, taxonomy fields and hierarchical models", async () => {
    const field = {
      list: false,
      required: false,
      unique: false,
      localized: false,
      visibility: "readWrite" as const,
      searchable: false,
    };
    const snapshot = applyOps(EMPTY_SNAPSHOT, [
      {
        op: "createTaxonomy",
        taxonomy: { id: "tax_topics", apiId: "Topics", displayName: "Subjects" },
      },
      {
        op: "createModel",
        model: {
          id: "mdl_doc",
          apiId: "Doc",
          pluralApiId: "Docs",
          displayName: "Doc",
          kind: "model",
          hierarchical: true,
          fields: [
            {
              ...field,
              id: "fld_topic",
              apiId: "topic",
              displayName: "Topic",
              type: "taxonomy",
              filterable: true,
              config: { taxonomyId: "tax_topics", leafOnly: true, rootTermId: "trm_tech" },
            },
          ],
        },
      },
    ]);
    const source = printConfig(snapshot);
    expect(source).toContain('taxonomies: [{ id: "tax_topics", apiId: "Topics"');
    expect(source).toContain("hierarchical: true");
    expect(source).toContain('taxonomy: "Topics",\n          leafOnly: true,\n          rootTerm');
    const config = await load(source);
    expect(resolveConfig(config, snapshot)).toEqual(snapshot);
    expect(planSchema(snapshot, resolveConfig(config, snapshot)).ops).toEqual([]);

    // Written by hand, without ids: matched by apiId; changes plan as updates.
    const handWritten = await load(`
      import { defineConfig, defineTaxonomy } from "@tessera-cms/cli";
      export default defineConfig({
        taxonomies: [defineTaxonomy({ apiId: "Topics", description: "What it's about" })],
        models: [{
          apiId: "Doc",
          fields: [{ apiId: "topic", type: "taxonomy", filterable: true, taxonomy: "Topics" }],
        }],
      });
    `);
    const desired = resolveConfig(handWritten, snapshot);
    expect(planSchema(snapshot, desired).ops.map((op) => op.op)).toEqual([
      "updateTaxonomy",
      "updateField",
      "updateModel",
    ]);
    expect(desired.taxonomies).toEqual([
      { id: "tax_topics", apiId: "Topics", displayName: "Topics", description: "What it's about" },
    ]);
    expect(desired.models[0]?.hierarchical).toBeUndefined();
    expect(desired.models[0]?.fields[0]?.config).toEqual({ taxonomyId: "tax_topics" });
    // Turning the hierarchy off drops every entry's parent, so it's destructive.
    expect(planSchema(snapshot, desired).destructive).not.toEqual([]);
  });

  it("names a taxonomy a field refers to but the config doesn't declare", () => {
    expect(() =>
      resolveConfig(
        {
          models: [
            {
              apiId: "Post",
              fields: [{ apiId: "topic", type: "taxonomy", filterable: true, taxonomy: "Tags" }],
            },
          ],
        },
        EMPTY_SNAPSHOT,
      ),
    ).toThrow('Post.topic: no taxonomy "Tags" in the config');
  });

  it("pulls, plans and applies translatable components: localized inner and component fields", async () => {
    // The SEO title is translated inside shared items, and Post.seo becomes items per locale.
    const translated: SchemaSnapshot = {
      ...blogSnapshot,
      models: blogSnapshot.models.map((model) => ({
        ...model,
        fields: model.fields.map((field) =>
          field.id === "fld_seo_title" || field.id === "fld_post_seo"
            ? { ...field, localized: true }
            : field,
        ),
      })),
    };
    const source = printConfig(translated);
    expect(source).toMatch(/apiId: "metaTitle",[^}]*localized: true/);
    expect(source).toMatch(/apiId: "seo",[^}]*localized: true/);
    const desired = resolveConfig(await load(source), blogSnapshot);
    expect(desired).toEqual(translated);
    const plan = planSchema(blogSnapshot, desired);
    expect(plan.ops.map((op) => describeOp(op, blogSnapshot, desired))).toEqual([
      expect.stringContaining("field Seo.metaTitle"),
      expect.stringContaining("field Post.seo"),
    ]);
    // Both move content between the shared and the locale documents.
    expect(plan.destructive).toHaveLength(2);
    expect(applyOps(blogSnapshot, plan.ops)).toEqual(translated);
    expect(planSchema(translated, desired).ops).toEqual([]);
  });
});
