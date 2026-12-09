import { describe, expect, it } from "vitest";
import { authorModel, blogSnapshot, field, postModel, seoComponent } from "./__fixtures__/blog";
import { applyOps } from "./applyOps";
import { planSchemaImport } from "./schemaImport";
import { EMPTY_SNAPSHOT, type ModelDef, type SchemaSnapshot } from "./schemaTypes";
import { getProjectTemplate, type ProjectTemplate, templateSchema } from "./templates";

const byApiId = (snapshot: SchemaSnapshot, apiId: string) =>
  snapshot.models.find((model) => model.apiId === apiId) as ModelDef;

describe("planSchemaImport", () => {
  it("pulls in what the picked items need and copies them with new ids", () => {
    const plan = planSchemaImport(blogSnapshot, EMPTY_SNAPSHOT, ["Post"]);
    expect(plan.issues).toEqual([]);
    expect(plan.items.map((item) => [item.apiId, item.selected, item.requiredBy])).toEqual([
      ["Seo", false, ["Post"]],
      ["Author", false, ["Post"]],
      ["Post", true, []],
      ["Category", false, ["Post"]],
    ]);
    const next = applyOps(EMPTY_SNAPSHOT, plan.ops);
    const post = byApiId(next, "Post");
    const author = byApiId(next, "Author");
    expect(post.id).not.toBe(postModel.id);
    expect(post.fields.map((f) => f.apiId)).toEqual(postModel.fields.map((f) => f.apiId));
    expect(post.fields.every((f) => !f.id.startsWith("fld_post"))).toBe(true);
    expect(post.fields.find((f) => f.apiId === "author")?.config?.allowedModelIds).toEqual([
      author.id,
    ]);
    const slug = post.fields.find((f) => f.apiId === "slug");
    expect(slug?.config?.slugSourceFieldId).toBe(post.titleFieldId);
    expect(next.enumerations[0]?.values.map((v) => v.apiId)).toEqual(["news", "guide", "opinion"]);
  });

  it("renames conflicting items with a free suffix by default", () => {
    const target: SchemaSnapshot = {
      models: [{ ...authorModel, id: "mdl_existing_author" }],
      enumerations: [],
    };
    const plan = planSchemaImport(blogSnapshot, target, ["Post"]);
    expect(plan.issues).toEqual([]);
    const author = plan.items.find((item) => item.apiId === "Author");
    expect(author).toMatchObject({
      action: "rename",
      targetApiId: "Author2",
      targetPluralApiId: "Authors2",
      conflict: { existingApiId: "Author", mergeable: true },
    });
    const next = applyOps(target, plan.ops);
    expect(byApiId(next, "Author2").displayName).toBe("Author 2");
    const reference = byApiId(next, "Post").fields.find((f) => f.apiId === "author");
    expect(reference?.config?.allowedModelIds).toEqual([byApiId(next, "Author2").id]);
  });

  it("takes a chosen name, and reports one that's taken", () => {
    const target: SchemaSnapshot = { models: [authorModel], enumerations: [] };
    const plan = planSchemaImport(blogSnapshot, target, ["Author"], {
      Author: { action: "rename", apiId: "Writer" },
    });
    expect(plan.items[0]).toMatchObject({ targetApiId: "Writer", targetPluralApiId: "Writers" });
    expect(plan.issues).toEqual([]);
    const taken = planSchemaImport(blogSnapshot, target, ["Author"], {
      Author: { action: "rename", apiId: "Authors" },
    });
    expect(taken.issues).toContainEqual(
      expect.objectContaining({ message: '"Authors" is taken too' }),
    );
  });

  it("merges into a compatible model by adding only the missing fields", () => {
    const existingAuthor: ModelDef = {
      ...authorModel,
      id: "mdl_here",
      fields: [field({ id: "fld_here_name", apiId: "name", type: "string", required: true })],
      titleFieldId: "fld_here_name",
    };
    const target: SchemaSnapshot = { models: [existingAuthor], enumerations: [] };
    const plan = planSchemaImport(blogSnapshot, target, ["Post"], { Author: { action: "merge" } });
    expect(plan.issues).toEqual([]);
    expect(plan.items.find((item) => item.apiId === "Author")).toMatchObject({
      action: "merge",
      targetApiId: "Author",
      adds: ["email"],
    });
    const next = applyOps(target, plan.ops);
    const author = byApiId(next, "Author");
    expect(author.id).toBe("mdl_here");
    expect(author.fields.map((f) => [f.id === "fld_here_name", f.apiId])).toEqual([
      [true, "name"],
      [false, "email"],
    ]);
    expect(byApiId(next, "Post").fields.find((f) => f.apiId === "author")?.config).toEqual({
      allowedModelIds: ["mdl_here"],
    });
  });

  it("refuses to merge incompatible shapes and renames instead", () => {
    const clash: ModelDef = {
      ...seoComponent,
      id: "mdl_other_seo",
      fields: [field({ id: "fld_x", apiId: "metaTitle", type: "text" })],
    };
    const plan = planSchemaImport(blogSnapshot, { models: [clash], enumerations: [] }, ["Seo"], {
      Seo: { action: "merge" },
    });
    expect(plan.items[0]).toMatchObject({
      action: "rename",
      targetApiId: "Seo2",
      conflict: { mergeable: false, reason: 'field "metaTitle" is string there and text here' },
    });
    expect(plan.issues).toContainEqual(
      expect.objectContaining({ message: expect.stringContaining('Can\'t merge "Seo"') }),
    );
  });

  it("merges enumerations by adding missing values", () => {
    const target: SchemaSnapshot = {
      models: [],
      enumerations: [
        {
          id: "enm_here",
          apiId: "Category",
          displayName: "Category",
          values: [{ id: "val_here", apiId: "news", displayName: "News" }],
        },
      ],
    };
    const plan = planSchemaImport(blogSnapshot, target, ["Category"], {
      Category: { action: "merge" },
    });
    const next = applyOps(target, plan.ops);
    expect(next.enumerations[0]?.values.map((v) => [v.apiId, v.id === "val_here"])).toEqual([
      ["news", true],
      ["guide", false],
      ["opinion", false],
    ]);
  });

  it("imports a starter template's models next to an existing schema", () => {
    const blog = templateSchema(getProjectTemplate("blog") as ProjectTemplate);
    const plan = planSchemaImport(blog, blogSnapshot, ["Post", "Author"]);
    expect(plan.issues).toEqual([]);
    const renamed = plan.items.filter((item) => item.action === "rename").map((i) => i.targetApiId);
    expect(renamed).toEqual(expect.arrayContaining(["Post2", "Author2", "Seo2", "Category2"]));
    expect(() => applyOps(blogSnapshot, plan.ops)).not.toThrow();
  });

  it("reports names the source doesn't have", () => {
    expect(planSchemaImport(blogSnapshot, EMPTY_SNAPSHOT, ["Nope"]).issues).toEqual([
      { opIndex: -1, path: "Nope", message: 'The source has no "Nope"' },
    ]);
  });
});
