import { describe, expect, it } from "vitest";
import { blogSnapshot, field, postModel } from "./__fixtures__/blog";
import type { ApiData } from "./entryData";
import type { ModelDef } from "./schemaTypes";
import { validateEntryData } from "./validateEntry";

const validPost: ApiData = {
  title: "Hello world",
  slug: "hello-world",
  category: "news",
  tags: ["intro"],
  seo: { component: "Seo", data: { metaTitle: "Hello" } },
  publishedOn: "2026-12-05",
  lastReviewedAt: "2026-12-05T10:00:00Z",
  rating: 5,
};

function errorsOf(data: ApiData, mode: "draft" | "publish" = "draft", model: ModelDef = postModel) {
  const result = validateEntryData(model, blogSnapshot, data, { mode });
  return result.ok ? [] : result.errors;
}

describe("validateEntryData", () => {
  it("accepts a valid post in both modes", () => {
    expect(errorsOf(validPost, "draft")).toEqual([]);
    expect(errorsOf(validPost, "publish")).toEqual([]);
  });

  it("enforces required only when publishing", () => {
    const { title: _title, ...withoutTitle } = validPost;
    expect(errorsOf(withoutTitle, "draft")).toEqual([]);
    expect(errorsOf({ ...validPost, title: "" }, "publish")).toEqual([
      { path: "title", code: "required", message: "title is required" },
    ]);
  });

  it("reports a regex mismatch as pattern", () => {
    const code = field({
      id: "fld_code",
      apiId: "code",
      type: "string",
      validations: { pattern: { regex: "^[A-Z]{3}$", message: "Three capital letters" } },
    });
    const model: ModelDef = { ...postModel, fields: [code] };
    expect(errorsOf({ code: "abc" }, "draft", model)).toEqual([
      { path: "code", code: "pattern", message: "Three capital letters" },
    ]);
  });

  it("reports an unknown enum value as enumValue", () => {
    expect(errorsOf({ category: "sports" }).map((e) => [e.path, e.code])).toEqual([
      ["category", "enumValue"],
    ]);
  });

  it("checks list minItems and maxItems", () => {
    expect(errorsOf({ tags: [] }).map((e) => e.code)).toEqual(["minItems"]);
    expect(errorsOf({ tags: ["a", "b", "c", "d"] }).map((e) => e.code)).toEqual(["maxItems"]);
  });

  it("reports nested component errors with the apiId path", () => {
    const seo = { component: "Seo", data: { metaTitle: "x".repeat(61) } };
    expect(errorsOf({ seo }).map((e) => [e.path, e.code])).toEqual([
      ["seo.metaTitle", "maxLength"],
    ]);
  });

  it("rejects a component the field doesn't allow", () => {
    const seo = { component: "Author", data: {} };
    expect(errorsOf({ seo }).map((e) => [e.path, e.code])).toEqual([["seo", "componentType"]]);
  });

  it("reports an unknown key as unknownField", () => {
    expect(errorsOf({ subtitle: "x" }).map((e) => [e.path, e.code])).toEqual([
      ["subtitle", "unknownField"],
    ]);
  });

  it("rejects a datetime without a Z suffix", () => {
    expect(errorsOf({ lastReviewedAt: "2026-12-05T10:00:00" }).map((e) => e.code)).toEqual([
      "type",
    ]);
  });

  it("rejects a non-integer for an int field and out-of-range values", () => {
    expect(errorsOf({ rating: 2.5 }).map((e) => e.code)).toEqual(["type"]);
    expect(errorsOf({ rating: 9 }).map((e) => e.code)).toEqual(["max"]);
  });
});
