import { describe, expect, it } from "vitest";
import {
  createMatcher,
  type FindQuery,
  FindQueryError,
  findInValue,
  type Matcher,
  type MatchRef,
  replaceInValue,
} from "./findReplace";
import type { RichTextNode } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

const field = (
  type: FieldDef["type"],
  list = false,
  overrides: Partial<FieldDef> = {},
): FieldDef => ({
  id: "fld_body",
  apiId: "body",
  displayName: "Body",
  type,
  list,
  required: false,
  unique: false,
  localized: false,
  visibility: "readWrite",
  filterable: false,
  searchable: false,
  ...overrides,
});

const EMPTY: SchemaSnapshot = { models: [], enumerations: [] };
const find = (
  fieldDef: FieldDef,
  value: unknown,
  matcher: Matcher,
  limit?: number,
  snapshot = EMPTY,
) => findInValue(fieldDef, value, matcher, { snapshot, ...(limit ? { limit } : {}) });
const replace = (
  fieldDef: FieldDef,
  value: unknown,
  matcher: Matcher,
  refs: readonly MatchRef[],
  snapshot = EMPTY,
) => replaceInValue(fieldDef, value, matcher, refs, snapshot);

const query = (find: string, replace: string, extra: Partial<FindQuery> = {}): FindQuery => ({
  find,
  replace,
  regex: false,
  flags: "",
  ...extra,
});

const text = (value: string, marks?: RichTextNode["marks"]): RichTextNode => ({
  type: "text",
  text: value,
  ...(marks ? { marks } : {}),
});

describe("plain text", () => {
  it("finds every occurrence with its context, literally", () => {
    const matcher = createMatcher(query("a.b", "X"));
    const matches = find(field("string"), "a.b and axb and a.b", matcher);
    expect(matches).toEqual([
      {
        occurrence: 0,
        path: "body",
        text: "a.b",
        replacement: "X",
        before: "",
        after: " and axb and a.b",
      },
      {
        occurrence: 1,
        path: "body",
        text: "a.b",
        replacement: "X",
        before: "a.b and axb and ",
        after: "",
      },
    ]);
  });

  it("replaces only the selected matches, and only while they're unchanged", () => {
    const matcher = createMatcher(query("cat", "dog", { flags: "i" }));
    const value = "Cat, cat and CAT";
    const [first, second, third] = find(field("text"), value, matcher);
    if (!first || !second || !third) throw new Error("expected three matches");
    expect(replace(field("text"), value, matcher, [first, third])).toEqual({
      value: "dog, cat and dog",
      replaced: 2,
      skipped: 0,
    });
    // Edited since the search: the selected match's context differs, so it's skipped.
    expect(replace(field("text"), "Cat, cat and the CAT", matcher, [third])).toEqual({
      value: "Cat, cat and the CAT",
      replaced: 0,
      skipped: 1,
    });
  });

  it("works item by item in lists", () => {
    const matcher = createMatcher(query("old", "new"));
    const value = ["old one", "fine", "old two"];
    const matches = find(field("string", true), value, matcher);
    expect(matches.map((match) => [match.occurrence, match.path])).toEqual([
      [0, "body[0]"],
      [1, "body[2]"],
    ]);
    expect(replace(field("string", true), value, matcher, matches).value).toEqual([
      "new one",
      "fine",
      "new two",
    ]);
  });

  it("skips fields that aren't text", () => {
    const matcher = createMatcher(query("1", "2"));
    expect(find(field("int"), 1, matcher)).toEqual([]);
  });
});

describe("regular expressions", () => {
  it("expand groups in the replacement", () => {
    const matcher = createMatcher(
      query("(?<first>\\w+)@(\\w+)\\.com", "$2 at $<first> ($&) $$", { regex: true }),
    );
    const [match] = find(field("string"), "mail ann@example.com now", matcher);
    expect(match?.replacement).toBe("example at ann (ann@example.com) $");
    expect(
      replace(field("string"), "mail ann@example.com now", matcher, match ? [match] : []).value,
    ).toBe("mail example at ann (ann@example.com) $ now");
  });

  it("honour flags", () => {
    const matcher = createMatcher(query("^line", "Row", { regex: true, flags: "im" }));
    expect(find(field("text"), "Line one\nline two", matcher)).toHaveLength(2);
  });

  it("refuse invalid, risky or empty-matching patterns", () => {
    const refused =
      (find: string, flags = "") =>
      () =>
        createMatcher(query(find, "", { regex: true, flags }));
    expect(refused("(unclosed")).toThrow(FindQueryError);
    expect(refused("(a+)+$")).toThrow(/Nested repetition/);
    expect(refused("(?:\\w*\\s?)*x")).toThrow(/Nested repetition/);
    expect(refused("(a)\\1")).toThrow(/Backreferences/);
    expect(refused("a*")).toThrow(/empty text/);
    expect(refused("a", "g")).toThrow(/Unknown flag/);
    expect(refused("x".repeat(201))).toThrow(/at most 200/);
    expect(() => createMatcher(query("", "x"))).toThrow(/Enter something/);
    // Bounded groups and classes are fine.
    expect(refused("(ab)+[+*]{2}")).not.toThrow();
  });

  it("stop at the match limit", () => {
    const matcher = createMatcher(query("a", "b"));
    expect(find(field("string"), "aaaaa", matcher, 3)).toHaveLength(3);
  });
});

describe("rich text", () => {
  const document = (): RichTextNode => ({
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [text("The "), text("launch", [{ type: "bold" }]), text(" date: launch day.")],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [
              {
                type: "paragraph",
                content: [
                  text("Read the ", []),
                  text("launch notes", [{ type: "link", attrs: { href: "https://x.dev" } }]),
                ],
              },
            ],
          },
        ],
      },
    ],
  });

  it("replaces inside text nodes, keeping nodes and marks", () => {
    const matcher = createMatcher(query("launch", "release"));
    const value = document();
    const matches = find(field("richText"), value, matcher);
    expect(matches.map((match) => [match.before, match.text, match.after])).toEqual([
      ["The ", "launch", " date: launch day."],
      ["The launch date: ", "launch", " day."],
      ["Read the ", "launch", " notes"],
    ]);
    const result = replace(field("richText"), value, matcher, matches);
    expect(result.replaced).toBe(3);
    expect(result.value).toEqual({
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [text("The "), text("release", [{ type: "bold" }]), text(" date: release day.")],
        },
        {
          type: "bulletList",
          content: [
            {
              type: "listItem",
              content: [
                {
                  type: "paragraph",
                  content: [
                    text("Read the ", []),
                    text("release notes", [{ type: "link", attrs: { href: "https://x.dev" } }]),
                  ],
                },
              ],
            },
          ],
        },
      ],
    });
    // The original is untouched.
    expect(value).toEqual(document());
  });

  it("lists matches that span text nodes but doesn't replace them", () => {
    const matcher = createMatcher(query("The launch", "A launch"));
    const value = document();
    const matches = find(field("richText"), value, matcher);
    expect(matches).toEqual([
      {
        occurrence: 0,
        path: "body",
        text: "The launch",
        replacement: "A launch",
        before: "",
        after: " date: launch day.",
        crossesNodes: true,
      },
    ]);
    expect(replace(field("richText"), value, matcher, matches)).toEqual({
      value,
      replaced: 0,
      skipped: 1,
    });
  });

  it("drops text nodes a replacement empties", () => {
    const matcher = createMatcher(query("launch", ""));
    const value = document();
    const [bold] = find(field("richText"), value, matcher);
    const result = replace(field("richText"), value, matcher, bold ? [bold] : []);
    expect(result.value).toMatchObject({
      content: [{ content: [text("The "), text(" date: launch day.")] }, { type: "bulletList" }],
    });
  });
});

describe("components", () => {
  const component = (id: string, apiId: string, fields: FieldDef[]): ModelDef => ({
    id,
    apiId,
    pluralApiId: `${apiId}s`,
    displayName: apiId,
    kind: "component",
    fields,
  });
  const seo = component("mdl_seo", "Seo", [
    field("string", false, { id: "fld_metaTitle", apiId: "metaTitle" }),
    field("slug", false, { id: "fld_handle", apiId: "handle" }),
  ]);
  const hero = component("mdl_hero", "Hero", [
    field("string", false, { id: "fld_heading", apiId: "heading" }),
    field("richText", false, { id: "fld_copy", apiId: "copy" }),
  ]);
  const card = component("mdl_card", "Card", [
    field("string", true, { id: "fld_tags", apiId: "tags" }),
    field("component", false, {
      id: "fld_seo",
      apiId: "seo",
      config: { allowedComponentIds: ["mdl_seo"] },
    }),
  ]);
  const snapshot: SchemaSnapshot = { models: [seo, hero, card], enumerations: [] };
  const seoField = field("component", false, {
    id: "fld_seo",
    apiId: "seo",
    config: { allowedComponentIds: ["mdl_seo"] },
  });
  const blocksField = field("component", true, {
    id: "fld_blocks",
    apiId: "blocks",
    config: { allowedComponentIds: ["mdl_hero", "mdl_card"] },
  });
  type Block = { component: string; data: Record<string, unknown> };
  const blocks = (): Block[] => [
    {
      component: "mdl_hero",
      data: {
        fld_heading: "Launch day",
        fld_copy: {
          type: "doc",
          content: [
            { type: "paragraph", content: [text("The "), text("launch", [{ type: "bold" }])] },
          ],
        },
      },
    },
    {
      component: "mdl_card",
      data: {
        fld_tags: ["launch", "news"],
        fld_seo: {
          component: "mdl_seo",
          data: { fld_metaTitle: "Our launch", fld_handle: "launch" },
        },
      },
    },
  ];
  const matcher = createMatcher(query("launch", "release", { flags: "i" }));

  it("searches text fields inside single components, with their path; slugs aren't", () => {
    const value = { component: "mdl_seo", data: { fld_metaTitle: "Launch", fld_handle: "launch" } };
    expect(find(seoField, value, matcher, undefined, snapshot)).toEqual([
      {
        occurrence: 0,
        path: "seo.metaTitle",
        text: "Launch",
        replacement: "release",
        before: "",
        after: "",
      },
    ]);
  });

  it("searches block lists recursively, in document order", () => {
    const matches = find(blocksField, blocks(), matcher, undefined, snapshot);
    expect(matches.map((match) => [match.occurrence, match.path, match.text])).toEqual([
      [0, "blocks[0].heading", "Launch"],
      [1, "blocks[0].copy", "launch"],
      [2, "blocks[1].tags[0]", "launch"],
      [3, "blocks[1].seo.metaTitle", "launch"],
    ]);
  });

  it("replaces only the selected matches, keeping the components' shape and marks", () => {
    const value = blocks();
    const matches = find(blocksField, value, matcher, undefined, snapshot);
    const chosen = matches.filter((match) => match.occurrence !== 2);
    const result = replace(blocksField, value, matcher, chosen, snapshot);
    expect(result.replaced).toBe(3);
    const expected = blocks();
    expected[0] = {
      component: "mdl_hero",
      data: {
        fld_heading: "release day",
        fld_copy: {
          type: "doc",
          content: [
            { type: "paragraph", content: [text("The "), text("release", [{ type: "bold" }])] },
          ],
        },
      },
    };
    expected[1] = {
      component: "mdl_card",
      data: {
        fld_tags: ["launch", "news"],
        fld_seo: {
          component: "mdl_seo",
          data: { fld_metaTitle: "Our release", fld_handle: "launch" },
        },
      },
    };
    expect(result.value).toEqual(expected);
    expect(value).toEqual(blocks());
  });

  it("skips a nested match whose text changed since the search", () => {
    const matches = find(blocksField, blocks(), matcher, undefined, snapshot);
    const edited = blocks();
    edited[0] = {
      component: "mdl_hero",
      data: { ...edited[0]?.data, fld_heading: "Launch night" },
    };
    const result = replace(blocksField, edited, matcher, matches.slice(0, 1), snapshot);
    expect(result).toMatchObject({ replaced: 0, skipped: 1 });
    expect(result.value).toEqual(edited);
  });
});
