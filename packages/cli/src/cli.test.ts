import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMPTY_SNAPSHOT, type SchemaSnapshot } from "@tessera/core";
import { afterEach, describe, expect, it } from "vitest";
import { blogSnapshot } from "../../core/src/__fixtures__/blog";
import { printConfig } from "./codegen";
import { ConfigError, resolveConfig, type TesseraConfig } from "./config";
import { loadConfig } from "./load";
import { describeOp, planSchema } from "./plan";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

/** Writes `source` as a config file in a fresh folder and loads it the way the CLI does. */
async function load(source: string): Promise<TesseraConfig> {
  const folder = await mkdtemp(join(tmpdir(), "tessera-cli-"));
  folders.push(folder);
  const path = join(folder, "tessera.config.ts");
  await writeFile(path, source);
  return await loadConfig(path);
}

/** The config with every id removed, as someone might write it by hand. */
function withoutIds(config: TesseraConfig): TesseraConfig {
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

    const kept: TesseraConfig = await load(printConfig(blogSnapshot));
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
});
