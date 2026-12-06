import { describe, expect, it } from "vitest";
import {
  defaultViewConfig,
  matchesFilter,
  type TableRow,
  viewConfigProblems,
} from "./contentViews";
import type { FieldDef, ModelDef } from "./schemaTypes";

const field = (
  overrides: Partial<FieldDef> & Pick<FieldDef, "id" | "apiId" | "type">,
): FieldDef => ({
  displayName: overrides.apiId,
  list: false,
  required: false,
  unique: false,
  localized: false,
  visibility: "readWrite",
  filterable: false,
  searchable: false,
  ...overrides,
});

const model: ModelDef = {
  id: "mdl_post",
  apiId: "Post",
  pluralApiId: "Posts",
  displayName: "Post",
  kind: "model",
  titleFieldId: "fld_title",
  fields: [
    field({ id: "fld_title", apiId: "title", type: "string" }),
    field({ id: "fld_rating", apiId: "rating", type: "float" }),
    field({ id: "fld_tags", apiId: "tags", type: "string", list: true }),
    field({ id: "fld_on", apiId: "publishedOn", type: "date", filterable: true }),
    field({ id: "fld_body", apiId: "body", type: "richText" }),
    field({
      id: "fld_author",
      apiId: "author",
      type: "reference",
      config: { allowedModelIds: ["mdl_a"] },
    }),
  ],
};

const row = (data: Record<string, unknown>): TableRow => ({
  data,
  createdAt: Date.parse("2026-12-01T10:00:00Z"),
  updatedAt: Date.parse("2026-12-05T23:30:00Z"),
  publishedAt: null,
  documentInStages: ["DRAFT"],
});

describe("content view filters", () => {
  const post = row({
    title: "Filtering with GraphQL",
    rating: 4.5,
    tags: ["graphql", "API"],
    publishedOn: "2026-12-03",
    body: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "text", text: "Use where filters" }] }],
    },
    author: null,
  });
  const matches = (
    field: string,
    op: Parameters<typeof matchesFilter>[2]["op"],
    value?: string | number | boolean | null,
  ) => matchesFilter(model, post, { field, op, value });

  it("match text case-insensitively, rich text by its words, and lists by element", () => {
    expect(matches("fld_title", "contains", "graphql")).toBe(true);
    expect(matches("fld_title", "notContains", "graphql")).toBe(false);
    expect(matches("fld_title", "eq", "filtering with graphql")).toBe(true);
    expect(matches("fld_body", "contains", "WHERE")).toBe(true);
    expect(matches("fld_tags", "contains", "api")).toBe(true);
    expect(matches("fld_tags", "contains", "rest")).toBe(false);
  });

  it("compare numbers and days; empty values only match emptiness", () => {
    expect(matches("fld_rating", "gte", 4.5)).toBe(true);
    expect(matches("fld_rating", "gt", 4.5)).toBe(false);
    expect(matches("fld_on", "lt", "2026-12-04")).toBe(true);
    expect(matches("fld_on", "eq", "2026-12-03")).toBe(true);
    expect(matches("updatedAt", "eq", "2026-12-05")).toBe(true);
    expect(matches("createdAt", "gt", "2026-12-01")).toBe(false);
    expect(matches("fld_author", "empty")).toBe(true);
    expect(matches("fld_author", "notEmpty")).toBe(false);
    expect(
      matchesFilter(model, row({ rating: null }), { field: "fld_rating", op: "gte", value: 1 }),
    ).toBe(false);
    expect(matches("stages", "notContains", "PUBLISHED")).toBe(true);
  });

  it("check views against the model", () => {
    expect(viewConfigProblems(model, defaultViewConfig(model))).toEqual([]);
    expect(
      viewConfigProblems(model, {
        columns: ["fld_gone"],
        filters: [{ field: "fld_author", op: "contains", value: "x" }],
        sort: { field: "fld_rating", direction: "asc" },
      }),
    ).toHaveLength(3);
  });
});
