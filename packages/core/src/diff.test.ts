import { describe, expect, it } from "vitest";
import { authorModel, blogSnapshot, field, postModel } from "./__fixtures__/blog";
import { applyOps } from "./applyOps";
import { diffSchemas } from "./diff";
import { EMPTY_SNAPSHOT, type ModelDef, type SchemaSnapshot } from "./schemaTypes";

/** Model and enumeration order carries no meaning; field order does. */
function normalize(snapshot: SchemaSnapshot): SchemaSnapshot {
  return {
    models: [...snapshot.models].sort((a, b) => a.id.localeCompare(b.id)),
    enumerations: [...snapshot.enumerations].sort((a, b) => a.id.localeCompare(b.id)),
  };
}

function expectRoundTrip(from: SchemaSnapshot, to: SchemaSnapshot) {
  const ops = diffSchemas(from, to);
  expect(normalize(applyOps(from, ops))).toEqual(normalize(to));
  return ops;
}

function withPost(update: (post: ModelDef) => ModelDef): SchemaSnapshot {
  return {
    ...blogSnapshot,
    models: blogSnapshot.models.map((model) => (model.id === postModel.id ? update(model) : model)),
  };
}

describe("diffSchemas", () => {
  it("round-trips empty → blog", () => {
    expectRoundTrip(EMPTY_SNAPSHOT, blogSnapshot);
  });

  it("renames a field apiId in place instead of replacing the field", () => {
    const renamed = withPost((post) => ({
      ...post,
      fields: post.fields.map((f) => (f.apiId === "title" ? { ...f, apiId: "headline" } : f)),
    }));
    const ops = expectRoundTrip(blogSnapshot, renamed);
    expect(ops).toEqual([
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_title",
        patch: { apiId: "headline" },
      },
    ]);
  });

  it("round-trips reordered fields", () => {
    const ops = expectRoundTrip(
      blogSnapshot,
      withPost((post) => ({ ...post, fields: [...post.fields].reverse() })),
    );
    expect(ops.map((op) => op.op)).toEqual(["reorderFields"]);
  });

  it("round-trips a deleted model", () => {
    const withoutAuthor: SchemaSnapshot = {
      enumerations: blogSnapshot.enumerations,
      models: blogSnapshot.models
        .filter((model) => model.id !== authorModel.id)
        .map((model) =>
          model.id === postModel.id
            ? { ...model, fields: model.fields.filter((f) => f.apiId !== "author") }
            : model,
        ),
    };
    const ops = expectRoundTrip(blogSnapshot, withoutAuthor);
    expect(ops.map((op) => op.op)).toEqual(["deleteField", "deleteModel"]);
  });

  it("round-trips a new model that references another new model created after it", () => {
    const book: ModelDef = {
      id: "mdl_book",
      apiId: "Book",
      pluralApiId: "Books",
      displayName: "Book",
      kind: "model",
      fields: [
        field({ id: "fld_book_title", apiId: "title", type: "string" }),
        field({
          id: "fld_book_publisher",
          apiId: "publisher",
          type: "reference",
          config: { allowedModelIds: ["mdl_publisher"] },
        }),
      ],
    };
    const publisher: ModelDef = {
      id: "mdl_publisher",
      apiId: "Publisher",
      pluralApiId: "Publishers",
      displayName: "Publisher",
      kind: "model",
      fields: [field({ id: "fld_publisher_name", apiId: "name", type: "string" })],
    };
    expectRoundTrip(blogSnapshot, {
      ...blogSnapshot,
      models: [...blogSnapshot.models, book, publisher],
    });
  });

  it("replaces a field whose type changed and clears a removed description both ways", () => {
    const retyped = withPost((post) => ({
      ...post,
      description: "Blog posts",
      fields: post.fields.map((f) =>
        f.apiId === "publishedOn" ? { ...f, type: "datetime" as const } : f,
      ),
    }));
    const ops = expectRoundTrip(blogSnapshot, retyped);
    expect(ops.map((op) => op.op)).toEqual([
      "deleteField",
      "addField",
      "reorderFields",
      "updateModel",
    ]);
    expectRoundTrip(retyped, blogSnapshot);
  });

  describe("field groups", () => {
    const groupedPost = withPost((post) => ({
      ...post,
      groups: [
        { id: "grp_seo", apiId: "seo", displayName: "SEO", kind: "tab" },
        { id: "grp_details", apiId: "details", displayName: "Details", kind: "section" },
      ],
      fields: post.fields.map((f) =>
        f.apiId === "seo"
          ? { ...f, groupId: "grp_seo" }
          : f.apiId === "rating" || f.apiId === "publishedOn"
            ? { ...f, groupId: "grp_details" }
            : f,
      ),
    }));
    const post = (snapshot: SchemaSnapshot) =>
      snapshot.models.find((model) => model.id === postModel.id) as ModelDef;

    it("round-trips adding groups and removing them again", () => {
      const ops = expectRoundTrip(blogSnapshot, groupedPost);
      expect(ops.map((op) => op.op)).toEqual([
        "createGroup",
        "createGroup",
        "updateField",
        "updateField",
        "updateField",
      ]);
      expect(expectRoundTrip(groupedPost, blogSnapshot).map((op) => op.op)).toEqual([
        "deleteGroup",
        "deleteGroup",
      ]);
    });

    it("round-trips a new model with groups", () => {
      expectRoundTrip(EMPTY_SNAPSHOT, groupedPost);
    });

    it("round-trips renamed, re-kinded, reordered and replaced groups", () => {
      const reworked = {
        ...groupedPost,
        models: groupedPost.models.map((model) =>
          model.id === postModel.id
            ? {
                ...model,
                groups: [
                  { id: "grp_meta", apiId: "meta", displayName: "Meta", kind: "tab" as const },
                  {
                    id: "grp_details",
                    apiId: "facts",
                    displayName: "Facts",
                    kind: "tab" as const,
                    description: "Numbers",
                  },
                ],
                fields: model.fields.map((f) =>
                  f.groupId === "grp_seo"
                    ? { ...f, groupId: "grp_meta" }
                    : f.apiId === "rating"
                      ? { ...f, groupId: undefined }
                      : f,
                ),
              }
            : model,
        ),
      };
      const ops = expectRoundTrip(groupedPost, reworked);
      expect(ops.map((op) => op.op)).toEqual([
        "createGroup",
        "updateGroup",
        "deleteGroup",
        "reorderGroups",
        "updateField",
        "updateField",
      ]);
      expect(post(applyOps(groupedPost, ops)).groups).toEqual(post(reworked).groups);
      expectRoundTrip(reworked, groupedPost);
    });
  });
});
