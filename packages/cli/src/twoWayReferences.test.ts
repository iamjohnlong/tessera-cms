import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyOps, EMPTY_SNAPSHOT, referencePairs } from "@tessera-cms/core";
import { afterEach, describe, expect, it } from "vitest";
import { blogSnapshot, field } from "../../core/src/__fixtures__/blog";
import { printConfig } from "./codegen";
import { ConfigError, resolveConfig, type SchemaConfig, type TesseraConfig } from "./config";
import { loadConfig } from "./load";
import { planSchema } from "./plan";
import { generateTypes } from "./typegen";
import { DEFAULT_SCALARS } from "./typegenOperations";

const folders: string[] = [];
afterEach(async () => {
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

async function load(source: string): Promise<TesseraConfig & SchemaConfig> {
  const folder = await mkdtemp(join(tmpdir(), "tessera-cli-"));
  folders.push(folder);
  const path = join(folder, "tessera.config.ts");
  await writeFile(path, source);
  const config = await loadConfig(path);
  if (!config.models) throw new Error("the config has no models");
  return { ...config, models: config.models };
}

/** The blog with Author.posts as the inverse of Post.author. */
const paired = applyOps(blogSnapshot, [
  {
    op: "addField",
    modelId: "mdl_author",
    field: field({
      id: "fld_author_posts",
      apiId: "posts",
      type: "reference",
      list: true,
      config: {
        allowedModelIds: ["mdl_post"],
        inverseOf: { modelId: "mdl_post", fieldId: "fld_post_author" },
      },
    }),
  },
]);

describe("two-way references in schema as code", () => {
  it("pull writes an inverse field as inverseOf, and the config resolves back to the schema", async () => {
    const source = printConfig(paired);
    expect(source).toContain('inverseOf: "Post.author"');
    const config = await load(source);
    expect(resolveConfig(config, paired)).toEqual(paired);
    expect(planSchema(paired, resolveConfig(config, paired)).ops).toEqual([]);
    // Without ids, against an empty schema: the pair is created together, in any model order.
    const bare = JSON.parse(
      JSON.stringify(config, (key, value) => (key === "id" ? undefined : value)),
    );
    const created = resolveConfig(bare, EMPTY_SNAPSHOT);
    const [pair] = referencePairs(created);
    expect(`${pair?.inverseModel.apiId}.${pair?.inverse.apiId}`).toBe("Author.posts");
    expect(`${pair?.ownerModel.apiId}.${pair?.owner.apiId}`).toBe("Post.author");
    expect(() => applyOps(EMPTY_SNAPSHOT, planSchema(EMPTY_SNAPSHOT, created).ops)).not.toThrow();
  });

  it("plans adding the inverse as one field, and removing the owning field as destructive", async () => {
    const config = await load(printConfig(paired));
    const adding = planSchema(blogSnapshot, resolveConfig(config, blogSnapshot));
    expect(adding.ops.map((op) => op.op)).toEqual(["addField"]);
    expect(adding.destructive).toEqual([]);
    const post = config.models.find((model) => model.apiId === "Post");
    const author = config.models.find((model) => model.apiId === "Author");
    if (!post || !author) throw new Error("no Post or Author");
    post.fields = post.fields.filter((candidate) => candidate.apiId !== "author");
    // The inverse names a field that's gone.
    expect(() => resolveConfig(config, paired)).toThrow(ConfigError);
    author.fields = author.fields.filter((candidate) => candidate.apiId !== "posts");
    expect(planSchema(paired, resolveConfig(config, paired)).destructive.length).toBeGreaterThan(0);
  });

  it("typegen notes what an inverse field reads", () => {
    const { code } = generateTypes({
      from: "tessera.config.ts",
      snapshot: paired,
      documents: [],
      scalars: DEFAULT_SCALARS,
    });
    expect(code).toContain("Inverse of Post.author: the Posts whose author references this entry.");
    expect(code).toContain("posts: (EntryRef<Post<Shallower<D>>, D>)[] | null;");
  });
});
