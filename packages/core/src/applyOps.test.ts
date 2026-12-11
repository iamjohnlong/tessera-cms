import { describe, expect, it } from "vitest";
import { blogSnapshot, categoryEnum, field, postModel, seoComponent } from "./__fixtures__/blog";
import { applyOps, isDestructiveOp, SchemaError, type SchemaIssue } from "./applyOps";
import type { SchemaOp } from "./ops";
import { EMPTY_SNAPSHOT, type ModelDef, type SchemaSnapshot } from "./schemaTypes";

function issuesOf(snapshot: SchemaSnapshot, ops: SchemaOp[]): SchemaIssue[] {
  try {
    applyOps(snapshot, ops);
  } catch (error) {
    if (error instanceof SchemaError) return error.issues;
    throw error;
  }
  throw new Error("expected applyOps to reject the ops");
}

const createBlog: SchemaOp[] = [
  { op: "createEnumeration", enumeration: categoryEnum },
  ...blogSnapshot.models.map((model): SchemaOp => ({ op: "createModel", model })),
];

const tagModel = (overrides: Partial<ModelDef> = {}): ModelDef => ({
  id: "mdl_tag",
  apiId: "Tag",
  pluralApiId: "Tags",
  displayName: "Tag",
  kind: "model",
  fields: [field({ id: "fld_tag_name", apiId: "name", type: "string" })],
  ...overrides,
});

describe("applyOps", () => {
  it("accepts a valid blog schema", () => {
    expect(applyOps(EMPTY_SNAPSHOT, createBlog)).toEqual(blogSnapshot);
  });

  it("does not mutate its input", () => {
    const before = structuredClone(blogSnapshot);
    applyOps(blogSnapshot, [
      { op: "deleteField", modelId: "mdl_post", fieldId: "fld_post_rating" },
    ]);
    expect(blogSnapshot).toEqual(before);
  });

  it("rejects a duplicate model apiId", () => {
    const issues = issuesOf(blogSnapshot, [
      { op: "createModel", model: tagModel({ apiId: "Post", pluralApiId: "PostItems" }) },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({ opIndex: 0, message: 'Duplicate type name "Post"' }),
    );
  });

  it("rejects a reserved field apiId", () => {
    const issues = issuesOf(blogSnapshot, [
      {
        op: "addField",
        modelId: "mdl_post",
        field: field({ id: "fld_x", apiId: "id", type: "string" }),
      },
    ]);
    expect(issues.map((issue) => issue.message)).toContain('"id" is a reserved field name');
  });

  it("rejects an invalid apiId", () => {
    const issues = issuesOf(blogSnapshot, [
      {
        op: "addField",
        modelId: "mdl_post",
        field: field({ id: "fld_x", apiId: "1abc", type: "string" }),
      },
    ]);
    expect(issues[0]?.message).toMatch(/^Invalid apiId "1abc"/);
    expect(issues[0]?.path).toBe("models.Post.fields.1abc");
  });

  it("rejects a blank display name", () => {
    const issues = issuesOf(blogSnapshot, [
      { op: "createModel", model: tagModel({ displayName: " " }) },
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_rating",
        patch: { displayName: "" },
      },
    ]);
    expect(issues.map((issue) => issue.message)).toEqual(
      expect.arrayContaining(['"Tag" needs a display name', 'Field "rating" needs a display name']),
    );
  });

  it("rejects a pattern that isn't a regular expression", () => {
    const issues = issuesOf(blogSnapshot, [
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_title",
        patch: { validations: { pattern: { regex: "[" } } },
      },
    ]);
    expect(issues[0]?.message).toMatch(/^The pattern of "title" isn't a valid regular expression/);
  });

  it("rejects a reference that targets a component", () => {
    const issues = issuesOf(blogSnapshot, [
      {
        op: "addField",
        modelId: "mdl_post",
        field: field({
          id: "fld_x",
          apiId: "related",
          type: "reference",
          config: { allowedModelIds: ["mdl_seo"] },
        }),
      },
    ]);
    expect(issues.map((issue) => issue.message)).toContain(
      'A reference can\'t target component "Seo"; use a component field',
    );
  });

  it("rejects a component field that targets a model", () => {
    const issues = issuesOf(blogSnapshot, [
      {
        op: "addField",
        modelId: "mdl_post",
        field: field({
          id: "fld_x",
          apiId: "block",
          type: "component",
          config: { allowedComponentIds: ["mdl_author"] },
        }),
      },
    ]);
    expect(issues.map((issue) => issue.message)).toContain(
      '"Author" is a model, not a component; use a reference field',
    );
  });

  it("rejects a component that contains itself", () => {
    const issues = issuesOf(blogSnapshot, [
      {
        op: "addField",
        modelId: seoComponent.id,
        field: field({
          id: "fld_x",
          apiId: "nested",
          type: "component",
          config: { allowedComponentIds: ["mdl_seo"] },
        }),
      },
    ]);
    expect(issues.map((issue) => issue.message)).toContain(
      'Component "Seo" contains itself (Seo → Seo)',
    );
  });

  it("rejects more than 64 filterable fields", () => {
    const fields = Array.from({ length: 65 }, (_, i) =>
      field({ id: `fld_f${i}`, apiId: `f${i}`, type: "string", filterable: true }),
    );
    const issues = issuesOf(EMPTY_SNAPSHOT, [{ op: "createModel", model: tagModel({ fields }) }]);
    expect(issues.map((issue) => issue.message)).toContain(
      "A model can have at most 64 filterable fields (has 65)",
    );
  });

  it("rejects unique without filterable instead of fixing it", () => {
    const issues = issuesOf(blogSnapshot, [
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_slug",
        patch: { filterable: false },
      },
    ]);
    expect(issues).toEqual([
      {
        opIndex: 0,
        path: "models.Post.fields.slug",
        message: "A unique field must also be filterable",
      },
    ]);
  });

  it("rejects a title field that is not a string", () => {
    const issues = issuesOf(blogSnapshot, [
      { op: "updateModel", modelId: "mdl_post", patch: { titleFieldId: "fld_post_rating" } },
    ]);
    expect(issues.map((issue) => issue.message)).toContain(
      "The title field must be a single (non-list) string field of the same model",
    );
  });

  it("rejects deleting an enumeration that a field still uses", () => {
    const issues = issuesOf(blogSnapshot, [
      { op: "deleteEnumeration", enumerationId: "enm_category" },
    ]);
    expect(issues).toEqual([
      {
        opIndex: 0,
        path: "models.Post.fields.category",
        message: 'Can\'t delete enumeration "Category": field "Post.category" still uses it',
      },
    ]);
  });

  it("allows deleting an enumeration together with the fields that use it", () => {
    const next = applyOps(blogSnapshot, [
      { op: "deleteField", modelId: "mdl_post", fieldId: "fld_post_category" },
      { op: "deleteEnumeration", enumerationId: "enm_category" },
    ]);
    expect(next.enumerations).toEqual([]);
  });

  it("rejects reorderFields with a missing id", () => {
    const ids = postModel.fields.map((f) => f.id).slice(1);
    const issues = issuesOf(blogSnapshot, [
      { op: "reorderFields", modelId: "mdl_post", fieldIds: ids },
    ]);
    expect(issues.map((issue) => issue.message)).toContain(
      'reorderFields must list exactly the current field ids of "Post"',
    );
  });

  it("clears the title field and slug source when their field is deleted", () => {
    const next = applyOps(blogSnapshot, [
      { op: "deleteField", modelId: "mdl_post", fieldId: "fld_post_title" },
    ]);
    const post = next.models.find((model) => model.id === "mdl_post");
    expect(post?.titleFieldId).toBeUndefined();
    expect(
      post?.fields.find((f) => f.id === "fld_post_slug")?.config?.slugSourceFieldId,
    ).toBeUndefined();
  });

  describe("field groups", () => {
    const seoTab = { id: "grp_seo", apiId: "seo", displayName: "SEO", kind: "tab" as const };
    const details = {
      id: "grp_details",
      apiId: "details",
      displayName: "Details",
      kind: "section" as const,
      collapsed: true,
    };
    const grouped = applyOps(blogSnapshot, [
      { op: "createGroup", modelId: "mdl_post", group: seoTab },
      { op: "createGroup", modelId: "mdl_post", group: details, position: 0 },
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_seo",
        patch: { groupId: "grp_seo" },
      },
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_rating",
        patch: { groupId: "grp_details" },
      },
    ]);
    const post = (snapshot: SchemaSnapshot) =>
      snapshot.models.find((model) => model.id === "mdl_post") as ModelDef;

    it("creates groups at their position and assigns fields to them", () => {
      expect(post(grouped).groups?.map((group) => group.id)).toEqual(["grp_details", "grp_seo"]);
      expect(post(grouped).fields.find((f) => f.id === "fld_post_seo")?.groupId).toBe("grp_seo");
    });

    it("ungroups the fields of a deleted group and drops an emptied group list", () => {
      const once = applyOps(grouped, [
        { op: "deleteGroup", modelId: "mdl_post", groupId: "grp_seo" },
      ]);
      expect(post(once).fields.find((f) => f.id === "fld_post_seo")).not.toHaveProperty("groupId");
      const none = applyOps(once, [
        { op: "deleteGroup", modelId: "mdl_post", groupId: "grp_details" },
      ]);
      expect(post(none)).toEqual(postModel);
    });

    it("rejects a field in a group that doesn't exist", () => {
      const issues = issuesOf(blogSnapshot, [
        {
          op: "updateField",
          modelId: "mdl_post",
          fieldId: "fld_post_seo",
          patch: { groupId: "grp_missing" },
        },
      ]);
      expect(issues).toContainEqual(
        expect.objectContaining({ message: 'Group "grp_missing" doesn\'t exist in "Post"' }),
      );
    });

    it("rejects duplicate and invalid group apiIds", () => {
      const issues = issuesOf(grouped, [
        { op: "updateGroup", modelId: "mdl_post", groupId: "grp_details", patch: { apiId: "seo" } },
        {
          op: "createGroup",
          modelId: "mdl_post",
          group: { id: "grp_bad", apiId: "1bad", displayName: "Bad", kind: "section" },
        },
      ]);
      expect(issues.map((issue) => issue.message)).toEqual(
        expect.arrayContaining(['Duplicate group apiId "seo"', expect.stringContaining('"1bad"')]),
      );
    });

    it("rejects reorderGroups that doesn't list every group", () => {
      const issues = issuesOf(grouped, [
        { op: "reorderGroups", modelId: "mdl_post", groupIds: ["grp_seo"] },
      ]);
      expect(issues[0]?.message).toBe(
        'reorderGroups must list exactly the current group ids of "Post"',
      );
    });

    it("treats group ops as non-destructive", () => {
      const ops: SchemaOp[] = [
        { op: "deleteGroup", modelId: "mdl_post", groupId: "grp_seo" },
        { op: "updateGroup", modelId: "mdl_post", groupId: "grp_seo", patch: { kind: "section" } },
        { op: "reorderGroups", modelId: "mdl_post", groupIds: ["grp_seo", "grp_details"] },
      ];
      expect(ops.some((op) => isDestructiveOp(op, grouped))).toBe(false);
    });
  });
});

describe("isDestructiveOp", () => {
  it("is true for deleteField and false for addField", () => {
    expect(
      isDestructiveOp(
        { op: "deleteField", modelId: "mdl_post", fieldId: "fld_post_rating" },
        blogSnapshot,
      ),
    ).toBe(true);
    expect(
      isDestructiveOp(
        {
          op: "addField",
          modelId: "mdl_post",
          field: field({ id: "fld_x", apiId: "subtitle", type: "string" }),
        },
        blogSnapshot,
      ),
    ).toBe(false);
  });

  it("is true when an enumeration value is removed or localization changes", () => {
    expect(
      isDestructiveOp(
        {
          op: "updateEnumeration",
          enumerationId: "enm_category",
          patch: { values: categoryEnum.values.slice(1) },
        },
        blogSnapshot,
      ),
    ).toBe(true);
    expect(
      isDestructiveOp(
        {
          op: "updateField",
          modelId: "mdl_post",
          fieldId: "fld_post_title",
          patch: { localized: false },
        },
        blogSnapshot,
      ),
    ).toBe(true);
    expect(
      isDestructiveOp(
        {
          op: "updateField",
          modelId: "mdl_post",
          fieldId: "fld_post_title",
          patch: { displayName: "Headline" },
        },
        blogSnapshot,
      ),
    ).toBe(false);
  });
});
