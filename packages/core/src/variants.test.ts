import { describe, expect, it } from "vitest";
import { blogSnapshot, field, postModel } from "./__fixtures__/blog";
import { applyOps, isDestructiveOp, SchemaError } from "./applyOps";
import { diffSchemas } from "./diff";
import type { SchemaOp } from "./ops";
import type { SchemaSnapshot } from "./schemaTypes";
import { validateEntryData } from "./validateEntry";
import { variantFields, variantModel } from "./variants";

function issuesOf(snapshot: SchemaSnapshot, ops: SchemaOp[]): string[] {
  try {
    applyOps(snapshot, ops);
    return [];
  } catch (error) {
    if (error instanceof SchemaError) return error.issues.map((issue) => issue.message);
    throw error;
  }
}

const variantsOn: SchemaOp = {
  op: "updateModel",
  modelId: postModel.id,
  patch: { variants: true },
};
const titleVaries: SchemaOp = {
  op: "updateField",
  modelId: postModel.id,
  fieldId: "fld_post_title",
  patch: { variant: true },
};
const withVariants = applyOps(blogSnapshot, [variantsOn, titleVaries]);
const post = withVariants.models.find((model) => model.id === postModel.id);

describe("variant schema", () => {
  it("marks the model and its variant fields", () => {
    expect(post?.variants).toBe(true);
    expect(post && variantFields(post).map((field) => field.apiId)).toEqual(["title"]);
  });

  it("needs variants on the model before a field can vary", () => {
    expect(issuesOf(blogSnapshot, [titleVaries])).toEqual([
      'Turn on variants for "Post" before marking fields as variant fields',
    ]);
  });

  it("reserves variant and variants in models with variants", () => {
    expect(
      issuesOf(blogSnapshot, [
        variantsOn,
        {
          op: "addField",
          modelId: postModel.id,
          field: field({ id: "fld_post_variants", apiId: "variants", type: "string" }),
        },
      ]),
    ).toEqual(['"variants" is reserved in models with variants']);
  });

  it("refuses unique, reference and component variant fields, and components with variants", () => {
    expect(
      issuesOf(blogSnapshot, [
        variantsOn,
        {
          op: "updateField",
          modelId: postModel.id,
          fieldId: "fld_post_slug",
          patch: { variant: true },
        },
        {
          op: "updateField",
          modelId: postModel.id,
          fieldId: "fld_post_author",
          patch: { variant: true },
        },
        {
          op: "updateField",
          modelId: postModel.id,
          fieldId: "fld_post_seo",
          patch: { variant: true },
        },
        { op: "updateModel", modelId: "mdl_seo", patch: { variants: true } },
      ]),
    ).toEqual([
      "A component can't have variants; the models that use it can",
      "A unique field can't vary by variant",
      "Fields of type reference can't vary by variant",
      "Fields of type component can't vary by variant",
    ]);
  });

  it("refuses making a variant field unique later", () => {
    expect(
      issuesOf(withVariants, [
        {
          op: "updateField",
          modelId: postModel.id,
          fieldId: "fld_post_title",
          patch: { unique: true, filterable: true },
        },
      ]),
    ).toEqual(["A unique field can't vary by variant"]);
  });

  it("counts turning variants off as destructive, and on as not", () => {
    expect(isDestructiveOp(variantsOn, blogSnapshot)).toBe(false);
    expect(isDestructiveOp(titleVaries, applyOps(blogSnapshot, [variantsOn]))).toBe(false);
    expect(
      isDestructiveOp(
        { op: "updateModel", modelId: postModel.id, patch: { variants: null } },
        withVariants,
      ),
    ).toBe(true);
    expect(
      isDestructiveOp(
        {
          op: "updateField",
          modelId: postModel.id,
          fieldId: "fld_post_title",
          patch: { variant: false },
        },
        withVariants,
      ),
    ).toBe(true);
  });

  it("round-trips the variant flags through diffSchemas", () => {
    expect(applyOps(blogSnapshot, diffSchemas(blogSnapshot, withVariants))).toEqual(withVariants);
    const off = applyOps(withVariants, [
      {
        op: "updateField",
        modelId: postModel.id,
        fieldId: "fld_post_title",
        patch: { variant: null },
      },
      { op: "updateModel", modelId: postModel.id, patch: { variants: null } },
    ]);
    expect(applyOps(withVariants, diffSchemas(withVariants, off))).toEqual(off);
  });
});

describe("variant validation", () => {
  if (!post) throw new Error("Post is missing");

  it("takes only variant fields", () => {
    const result = validateEntryData(
      variantModel(post, new Set(["slug"])),
      withVariants,
      {
        slug: "hello",
      },
      { mode: "draft" },
    );
    expect(result.ok ? [] : result.errors.map((error) => error.code)).toEqual(["unknownField"]);
  });

  it("requires a required field only when the variant sets it", () => {
    const publish = (data: Record<string, unknown>) => {
      const result = validateEntryData(
        variantModel(post, new Set(Object.keys(data))),
        withVariants,
        data,
        { mode: "publish" },
      );
      return result.ok ? [] : result.errors.map((error) => `${error.path}:${error.code}`);
    };
    expect(publish({})).toEqual([]);
    expect(publish({ title: "For VIPs" })).toEqual([]);
    expect(publish({ title: "" })).toEqual(["title:required"]);
  });
});
