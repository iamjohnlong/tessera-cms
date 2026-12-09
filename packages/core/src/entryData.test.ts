import { describe, expect, it } from "vitest";
import { blogSnapshot, postModel } from "./__fixtures__/blog";
import { slugify, toApi, toStored } from "./entryData";
import { buildSearchText, indexValues } from "./indexing";
import { splitLocalized } from "./localizedData";

const fieldOf = (apiId: string) => {
  const found = postModel.fields.find((f) => f.apiId === apiId);
  if (!found) throw new Error(`no field ${apiId}`);
  return found;
};

describe("toStored / toApi", () => {
  const apiData = {
    title: "Hi",
    category: "guide",
    seo: { id: "cmp_seo", component: "Seo", data: { metaTitle: "Meta" } },
  };

  it("stores field ids, enum value ids and component model ids, and converts back", () => {
    const stored = toStored(postModel, blogSnapshot, apiData);
    expect(stored).toEqual({
      fld_post_title: "Hi",
      fld_post_category: "val_guide",
      fld_post_seo: { id: "cmp_seo", component: "mdl_seo", data: { fld_seo_title: "Meta" } },
    });
    expect(toApi(postModel, blogSnapshot, stored)).toEqual(apiData);
  });

  it("splits localized and neutral values", () => {
    const stored = toStored(postModel, blogSnapshot, apiData);
    expect(splitLocalized(postModel, blogSnapshot, stored)).toEqual({
      localized: { fld_post_title: "Hi" },
      neutral: {
        fld_post_category: "val_guide",
        fld_post_seo: { id: "cmp_seo", component: "mdl_seo", data: { fld_seo_title: "Meta" } },
      },
    });
  });
});

describe("indexValues", () => {
  it("indexes absent values as null and skips non-filterable fields", () => {
    expect(indexValues(fieldOf("slug"), undefined)).toEqual([null]);
    expect(indexValues(fieldOf("slug"), "hello")).toEqual(["hello"]);
    expect(indexValues(fieldOf("rating"), 3)).toEqual([]);
  });

  it("does not index strings over 1024 characters", () => {
    expect(indexValues(fieldOf("slug"), "a".repeat(1025))).toEqual([]);
  });
});

describe("buildSearchText", () => {
  it("joins searchable strings and rich text nodes", () => {
    const body = {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Body" }] }],
    };
    expect(
      buildSearchText(postModel, blogSnapshot, {
        fld_post_title: "Title",
        fld_post_body: body,
        fld_post_slug: "s",
      }),
    ).toBe("Title\nBody");
  });
});

describe("slugify", () => {
  it("strips accents and collapses separators", () => {
    expect(slugify("  Crème Brûlée — 2026 Edition! ")).toBe("creme-brulee-2026-edition");
  });
});
