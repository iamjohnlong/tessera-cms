import { describe, expect, it } from "vitest";
import { blogSnapshot, field } from "./__fixtures__/blog";
import { applyOps, isDestructiveOp, SchemaError } from "./applyOps";
import { describeOp } from "./describeOp";
import { diffSchemas } from "./diff";
import { toApi, toStored } from "./entryData";
import { cardinalityLabel, pairsOfOwner, referencePairs } from "./inverse";
import type { SchemaOp } from "./ops";
import { lintSchema } from "./schemaLint";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

const messages = (snapshot: SchemaSnapshot, ops: SchemaOp[]): string[] => {
  try {
    applyOps(snapshot, ops);
  } catch (error) {
    if (error instanceof SchemaError) return error.issues.map((issue) => issue.message);
    throw error;
  }
  return [];
};

const tag: ModelDef = {
  id: "mdl_tag",
  apiId: "Tag",
  pluralApiId: "Tags",
  displayName: "Tag",
  kind: "model",
  fields: [field({ id: "fld_tag_name", apiId: "name", type: "string" })],
};

/** Post.author (single) with Author.posts (list) as its inverse: n:1 read from the owner. */
const inverse = (overrides: Partial<FieldDef> = {}): FieldDef =>
  field({
    id: "fld_author_posts",
    apiId: "posts",
    type: "reference",
    list: true,
    config: {
      allowedModelIds: ["mdl_post"],
      inverseOf: { modelId: "mdl_post", fieldId: "fld_post_author" },
    },
    ...overrides,
  });

const addInverse = (overrides: Partial<FieldDef> = {}): SchemaOp => ({
  op: "addField",
  modelId: "mdl_author",
  field: inverse(overrides),
});

const paired = applyOps(blogSnapshot, [addInverse()]);

describe("two-way references", () => {
  it("accepts an inverse field and reads the pair from both sides", () => {
    const [pair] = referencePairs(paired);
    expect(pair?.ownerModel.apiId).toBe("Post");
    expect(pair?.owner.apiId).toBe("author");
    expect(pair?.inverseModel.apiId).toBe("Author");
    expect(pair && cardinalityLabel(pair)).toBe("n:1");
    expect(pairsOfOwner(paired, "mdl_post", "fld_post_author")).toHaveLength(1);
  });

  it("accepts 1:1, 1:n and n:m pairs, and one inverse per model of a union", () => {
    const union: SchemaOp[] = [
      { op: "createModel", model: tag },
      {
        op: "addField",
        modelId: "mdl_post",
        field: field({
          id: "fld_post_related",
          apiId: "related",
          type: "reference",
          list: true,
          config: { allowedModelIds: ["mdl_author", "mdl_tag"] },
        }),
      },
      addInverse({
        id: "fld_author_related",
        apiId: "relatedPosts",
        config: {
          allowedModelIds: ["mdl_post"],
          inverseOf: { modelId: "mdl_post", fieldId: "fld_post_related" },
        },
      }),
      {
        op: "addField",
        modelId: "mdl_tag",
        field: inverse({
          id: "fld_tag_post",
          apiId: "post",
          list: false,
          config: {
            allowedModelIds: ["mdl_post"],
            inverseOf: { modelId: "mdl_post", fieldId: "fld_post_related" },
          },
        }),
      },
      addInverse({ id: "fld_author_post", apiId: "post", list: false }),
    ];
    const next = applyOps(blogSnapshot, union);
    expect(
      referencePairs(next)
        .map((pair) => `${pair.inverseModel.apiId}.${pair.inverse.apiId} ${cardinalityLabel(pair)}`)
        .sort(),
    ).toEqual(["Author.post 1:1", "Author.relatedPosts n:m", "Tag.post 1:n"]);
  });

  it("rejects an inverse that doesn't fit its owning field", () => {
    expect(
      messages(blogSnapshot, [
        addInverse({
          config: {
            allowedModelIds: ["mdl_post"],
            inverseOf: { modelId: "mdl_post", fieldId: "fld_post_title" },
          },
        }),
      ]),
    ).toContain('"Post.title" is a string field; only a reference field has an inverse');
    expect(
      messages(blogSnapshot, [
        { op: "createModel", model: tag },
        { op: "addField", modelId: "mdl_tag", field: inverse({ id: "fld_tag_posts" }) },
      ]),
    ).toContain('"Post.author" doesn\'t reference "Tag", so "Tag.posts" can\'t be its inverse');
    expect(
      messages(blogSnapshot, [
        addInverse({
          config: {
            allowedModelIds: ["mdl_author"],
            inverseOf: { modelId: "mdl_post", fieldId: "fld_post_author" },
          },
        }),
      ]),
    ).toContain('An inverse field\'s allowed model is the owning model ("Post")');
    expect(messages(paired, [addInverse({ id: "fld_author_posts2", apiId: "posts2" })])).toContain(
      '"Post.author" already has an inverse in "Author"',
    );
    expect(messages(blogSnapshot, [addInverse({ required: true, filterable: true })])).toContain(
      "An inverse field stores nothing, so it can't be required, filterable",
    );
    // The inverse of an inverse.
    expect(
      messages(paired, [
        {
          op: "addField",
          modelId: "mdl_post",
          field: field({
            id: "fld_post_back",
            apiId: "back",
            type: "reference",
            config: {
              allowedModelIds: ["mdl_author"],
              inverseOf: { modelId: "mdl_author", fieldId: "fld_author_posts" },
            },
          }),
        },
      ]),
    ).toContain('"Author.posts" is itself an inverse field; name the field that stores the links');
  });

  it("rejects inverse fields on or of components", () => {
    expect(
      messages(blogSnapshot, [
        {
          op: "addField",
          modelId: "mdl_seo",
          field: inverse({ id: "fld_seo_posts" }),
        },
      ]),
    ).toContain("A component can't have an inverse field: only entries are referenced");
    expect(
      messages(blogSnapshot, [
        {
          op: "addField",
          modelId: "mdl_seo",
          field: field({
            id: "fld_seo_author",
            apiId: "author",
            type: "reference",
            config: { allowedModelIds: ["mdl_author"] },
          }),
        },
        addInverse({
          config: {
            allowedModelIds: ["mdl_seo"],
            inverseOf: { modelId: "mdl_seo", fieldId: "fld_seo_author" },
          },
        }),
      ]),
    ).toContain(
      '"Seo.author" is a field of a component; references inside components can\'t be two-way',
    );
  });

  it("can't turn a field into an inverse, or an inverse into a stored field", () => {
    const patch = (fieldId: string, modelId: string, config: FieldDef["config"]): SchemaOp => ({
      op: "updateField",
      modelId,
      fieldId,
      patch: { config: config ?? null },
    });
    const message =
      "A field can't become, or stop being, the inverse of another field: delete it and add a new one";
    expect(
      messages(paired, [
        patch("fld_author_posts", "mdl_author", { allowedModelIds: ["mdl_post"] }),
      ]),
    ).toContain(message);
    // Renaming and changing how many entries it holds are fine.
    const next = applyOps(paired, [
      {
        op: "updateField",
        modelId: "mdl_author",
        fieldId: "fld_author_posts",
        patch: { apiId: "articles", list: false },
      },
    ]);
    expect(referencePairs(next)[0]?.inverse.apiId).toBe("articles");
  });

  it("deleting the owning field, its model or its target deletes the inverse; all destructive", () => {
    const deleteOwner: SchemaOp = {
      op: "deleteField",
      modelId: "mdl_post",
      fieldId: "fld_post_author",
    };
    const afterOwner = applyOps(paired, [deleteOwner]);
    expect(referencePairs(afterOwner)).toEqual([]);
    expect(
      afterOwner.models.find((m) => m.id === "mdl_author")?.fields.map((f) => f.apiId),
    ).toEqual(["name", "email"]);
    expect(isDestructiveOp(deleteOwner, paired)).toBe(true);

    const afterModel = applyOps(paired, [{ op: "deleteModel", modelId: "mdl_post" }]);
    expect(afterModel.models.find((m) => m.id === "mdl_author")?.fields).toHaveLength(2);

    // Deleting the inverse leaves a one-way reference.
    const deleteInverse: SchemaOp = {
      op: "deleteField",
      modelId: "mdl_author",
      fieldId: "fld_author_posts",
    };
    expect(applyOps(paired, [deleteInverse])).toEqual(blogSnapshot);
    expect(isDestructiveOp(deleteInverse, paired)).toBe(true);
    expect(describeOp(deleteInverse, paired, blogSnapshot)).toBe(
      "- field Author.posts (an inverse field: the links stay on the owning field)",
    );

    // The owning field stops referencing the model: its inverse there goes.
    const withTag = applyOps(paired, [{ op: "createModel", model: tag }]);
    const retarget: SchemaOp = {
      op: "updateField",
      modelId: "mdl_post",
      fieldId: "fld_post_author",
      patch: { config: { allowedModelIds: ["mdl_tag"] } },
    };
    expect(referencePairs(applyOps(withTag, [retarget]))).toEqual([]);
    expect(isDestructiveOp(retarget, withTag)).toBe(true);
    expect(
      isDestructiveOp(
        { ...retarget, patch: { config: { allowedModelIds: ["mdl_author", "mdl_tag"] } } },
        withTag,
      ),
    ).toBe(false);
  });

  it("diffs round-trip: adding, changing and removing pairs", () => {
    for (const [from, to] of [
      [blogSnapshot, paired],
      [paired, blogSnapshot],
      [
        paired,
        applyOps(paired, [{ op: "deleteField", modelId: "mdl_post", fieldId: "fld_post_author" }]),
      ],
    ] as const) {
      const ops = diffSchemas(from, to);
      const sort = (snapshot: SchemaSnapshot) =>
        [...snapshot.models].sort((a, b) => a.id.localeCompare(b.id));
      expect(sort(applyOps(from, ops))).toEqual(sort(to));
    }
    expect(describeOp(addInverse(), blogSnapshot, paired)).toBe(
      "+ field Author.posts (reference list, inverse of Post.author)",
    );
  });

  it("stores nothing for an inverse field", () => {
    const author = paired.models.find((m) => m.id === "mdl_author") as ModelDef;
    expect(toStored(author, paired, { name: "Ada", posts: ["a", "b"] })).toEqual({
      fld_author_name: "Ada",
    });
    expect(toApi(author, paired, { fld_author_name: "Ada", fld_author_posts: ["a"] })).toEqual({
      name: "Ada",
    });
  });

  it("lint: a paired reference has a way back, and a one-way one offers the inverse", () => {
    const rule = (snapshot: SchemaSnapshot) =>
      lintSchema(snapshot).find(
        (finding) => finding.rule === "one-way-reference" && finding.target === "Post.author",
      );
    expect(rule(paired)).toBeUndefined();
    const finding = rule(blogSnapshot);
    expect(finding?.fix?.title).toBe("Add Author.posts as the inverse of Post.author");
    const fixed = applyOps(blogSnapshot, finding?.fix?.ops ?? []);
    expect(referencePairs(fixed)[0]?.inverse.apiId).toBe("posts");
  });
});
