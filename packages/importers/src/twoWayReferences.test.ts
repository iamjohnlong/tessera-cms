import { applyOps, EMPTY_SNAPSHOT, referencePairs } from "@tessera-cms/core";
import { describe, expect, it } from "vitest";
import { blogSnapshot, field } from "../../core/src/__fixtures__/blog";
import { mergeSchemas } from "./mergeSchema";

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

describe("two-way references in imported schemas", () => {
  it("keeps a pair when a bundle's schema merges into an empty or an existing schema", () => {
    const fresh = mergeSchemas(EMPTY_SNAPSHOT, paired);
    expect(fresh.conflicts).toEqual([]);
    expect(referencePairs(applyOps(EMPTY_SNAPSHOT, fresh.ops))).toHaveLength(1);

    // The live schema has the same models under other ids: the inverse follows the live field.
    const live = JSON.parse(
      JSON.stringify(blogSnapshot).replaceAll("mdl_", "mdl_live").replaceAll("fld_", "fld_live"),
    );
    const merged = mergeSchemas(live, paired);
    expect(merged.conflicts).toEqual([]);
    const [pair] = referencePairs(applyOps(live, merged.ops));
    expect(pair?.owner.id).toBe("fld_livepost_author");
    expect(pair?.ownerModel.id).toBe("mdl_livepost");
    expect(pair?.inverse.config?.allowedModelIds).toEqual(["mdl_livepost"]);
  });
});
