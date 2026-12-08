import { describe, expect, it } from "vitest";
import { type BrandKit, brandInstructions, EMPTY_BRAND_KIT, resolveBrandKit } from "./brandKit";
import { applyBrandFix, applyEntryBrandFix, createBrandLinter, lintEntry } from "./brandLint";
import type { RichTextNode } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

const kit = (patch: Partial<BrandKit> = {}): BrandKit => ({ ...EMPTY_BRAND_KIT, ...patch });
const checks = (patch: Partial<BrandKit["checks"]>): Pick<BrandKit, "checks"> => ({
  checks: { ...EMPTY_BRAND_KIT.checks, ...patch },
});
const lint = (text: string, brand: BrandKit, locale = "en", markdown = false) =>
  createBrandLinter(brand, locale).text(text, { markdown });

describe("terms", () => {
  const brand = kit({
    bannedTerms: [
      { term: "utilize", replacement: "use", reason: "plain words" },
      { term: "Ninja", matchCase: true },
      { term: "best in class" },
    ],
    preferredTerms: [{ use: "sign in", avoid: "login" }],
  });

  it("matches whole words in any capitalization, with the replacement in the same case", () => {
    const issues = lint("Utilize it. We UTILIZE tools; utilized and reutilize don't count.", brand);
    expect(
      issues.map(({ rule, from, to, text, suggestion }) => ({ rule, from, to, text, suggestion })),
    ).toEqual([
      { rule: "bannedTerm", from: 0, to: 7, text: "Utilize", suggestion: "Use" },
      { rule: "bannedTerm", from: 15, to: 22, text: "UTILIZE", suggestion: "USE" },
    ]);
    expect(issues[0]?.message).toBe("“utilize” is banned: plain words. Write “use” instead.");
    expect(issues[0]?.severity).toBe("error");
  });

  it("respects match case, and matches multi-word terms across any whitespace", () => {
    expect(lint("a ninja, a Ninja", brand).map((issue) => issue.from)).toEqual([11]);
    const multi = lint("Our best\nin class tool", brand);
    expect(multi).toMatchObject([{ rule: "bannedTerm", text: "best\nin class" }]);
    expect(multi[0]).not.toHaveProperty("suggestion");
  });

  it("suggests the preferred term", () => {
    expect(lint("Login to continue, then login again.", brand)).toMatchObject([
      { rule: "preferredTerm", severity: "warning", text: "Login", suggestion: "Sign in" },
      { rule: "preferredTerm", text: "login", suggestion: "sign in" },
    ]);
  });

  it("skips Markdown code", () => {
    expect(lint("`utilize()`\n```\nutilize\n```\nutilize", brand, "en", true)).toMatchObject([
      { from: 28, text: "utilize" },
    ]);
  });
});

describe("structured checks", () => {
  it("flags sentences longer than the limit", () => {
    const brand = kit(checks({ maxSentenceWords: 5 }));
    const issues = lint("One two three four five. One two three four five six! Short.", brand);
    expect(issues).toMatchObject([
      { rule: "sentenceLength", from: 25, to: 53, text: "One two three four five six!" },
    ]);
    expect(issues[0]?.message).toContain("6 words");
  });

  it("wants headings in sentence case, keeping proper nouns and acronyms", () => {
    const brand = kit({ ...checks({ sentenceCaseHeadings: true }), properNouns: ["Tessera"] });
    const linter = createBrandLinter(brand, "en");
    expect(
      linter.text("Getting Started With Tessera and the API", { heading: true }),
    ).toMatchObject([
      {
        rule: "headingCase",
        from: 0,
        to: 40,
        suggestion: "Getting started with Tessera and the API",
      },
    ]);
    expect(linter.text("Release notes: What changed", { heading: true })).toEqual([]);
    // Only headings are checked.
    expect(linter.text("Getting Started")).toEqual([]);
    expect(linter.text("Intro\n## Getting Started\ntext", { markdown: true })).toMatchObject([
      { rule: "headingCase", from: 9, to: 24, text: "Getting Started" },
    ]);
  });

  it("flags exclamation marks, but not Markdown images", () => {
    const brand = kit(checks({ noExclamationMarks: true }));
    expect(lint("Wow!! ![alt](x.png)", brand, "en", true)).toMatchObject([
      { rule: "exclamation", from: 3, to: 5, suggestion: "." },
    ]);
  });

  it("checks the Oxford comma either way", () => {
    const always = kit(checks({ oxfordComma: "always" }));
    expect(lint("We like red, white and blue.", always)).toMatchObject([
      { rule: "oxfordComma", from: 18, to: 19, suggestion: ", " },
    ]);
    expect(lint("We like red, white, and blue. However, we tried and failed.", always)).toEqual([]);
    const never = kit(checks({ oxfordComma: "never" }));
    const text = "We like red, white, and blue.";
    const issues = lint(text, never);
    expect(issues).toMatchObject([{ rule: "oxfordComma", from: 18, to: 19, text: "," }]);
    expect(applyBrandFix(text, issues[0] as (typeof issues)[number])).toBe(
      "We like red, white and blue.",
    );
  });

  it("flags the other spelling variant", () => {
    expect(lint("The Colour of the organisation", kit(checks({ spelling: "us" })))).toMatchObject([
      { rule: "spelling", text: "Colour", suggestion: "Color" },
      { rule: "spelling", text: "organisation", suggestion: "organization" },
    ]);
    expect(lint("The color", kit(checks({ spelling: "uk" })))).toMatchObject([
      { suggestion: "colour" },
    ]);
  });

  it("checks nothing when the kit is empty", () => {
    expect(createBrandLinter(EMPTY_BRAND_KIT, "en").empty).toBe(true);
    expect(lint("Utilize it!", EMPTY_BRAND_KIT)).toEqual([]);
  });
});

describe("locale overrides", () => {
  const brand = kit({
    voice: "Friendly.",
    bannedTerms: [{ term: "cheap", replacement: "affordable" }],
    ...checks({ sentenceCaseHeadings: true, spelling: "us" }),
    locales: [
      {
        locale: "de",
        voice: "Use du.",
        bannedTerms: [{ term: "billig", replacement: "günstig" }],
        preferredTerms: [],
        rules: [],
        checks: { sentenceCaseHeadings: false, spelling: "off" },
      },
      {
        locale: "en-GB",
        voice: "",
        bannedTerms: [{ term: "cheap", replacement: "good value" }],
        preferredTerms: [],
        rules: [],
        checks: { spelling: "uk" },
      },
    ],
  });

  it("adds the locale's terms and overrides its checks; a region falls back to its language", () => {
    const german = createBrandLinter(brand, "de-AT");
    expect(german.text("Billig und cheap")).toMatchObject([
      { text: "Billig", suggestion: "Günstig" },
      { text: "cheap", suggestion: "affordable" },
    ]);
    expect(german.text("Die Neuen Funktionen", { heading: true })).toEqual([]);
    expect(createBrandLinter(brand, "en").text("Neue Funktionen", { heading: true })).toHaveLength(
      1,
    );
    const british = createBrandLinter(brand, "en-GB");
    expect(british.text("cheap color")).toMatchObject([
      { text: "cheap", suggestion: "good value" },
      { text: "color", suggestion: "colour" },
    ]);
    expect(resolveBrandKit(brand, "de").voice).toBe("Friendly.\nUse du.");
  });

  it("puts the resolved kit in the AI instructions", () => {
    const text = brandInstructions(brand, "de");
    expect(text).toContain("Friendly.\nUse du.");
    expect(text).toContain('"billig": write "günstig" instead');
    expect(text).not.toContain("sentence case");
    expect(brandInstructions(EMPTY_BRAND_KIT, "en")).toBe("");
  });
});

describe("rich text", () => {
  const brand = kit({
    bannedTerms: [{ term: "utilize", replacement: "use" }],
    ...checks({ sentenceCaseHeadings: true }),
  });
  const doc: RichTextNode = {
    type: "doc",
    content: [
      { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Why We Win" }] },
      { type: "codeBlock", content: [{ type: "text", text: "utilize()" }] },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "We " },
          { type: "text", text: "utilize", marks: [{ type: "bold" }] },
          { type: "hardBreak" },
          { type: "text", text: "utilize", marks: [{ type: "code" }] },
          { type: "text", text: " and utilize" },
        ],
      },
      {
        type: "bulletList",
        content: [
          {
            type: "listItem",
            content: [{ type: "paragraph", content: [{ type: "text", text: "Utilize it" }] }],
          },
        ],
      },
    ],
  };

  it("reports offsets per textblock, skipping code", () => {
    const issues = createBrandLinter(brand, "en").richText(doc);
    expect(issues.map(({ rule, block, from, to }) => ({ rule, block, from, to }))).toEqual([
      { rule: "headingCase", block: 0, from: 0, to: 10 },
      { rule: "bannedTerm", block: 1, from: 3, to: 10 },
      { rule: "bannedTerm", block: 1, from: 23, to: 30 },
      { rule: "bannedTerm", block: 2, from: 0, to: 7 },
    ]);
  });

  it("applies a fix inside one text node, keeping marks", () => {
    const issues = createBrandLinter(brand, "en").richText(doc);
    const fixed = applyBrandFix(doc, issues[1] as (typeof issues)[number]);
    expect(fixed).toMatchObject({
      content: [
        {},
        {},
        {
          content: [
            { text: "We " },
            { text: "use", marks: [{ type: "bold" }] },
            { type: "hardBreak" },
            { text: "utilize" },
            { text: " and utilize" },
          ],
        },
        {},
      ],
    });
    // The original is untouched.
    expect(doc.content?.[2]?.content?.[1]?.text).toBe("utilize");
    // A stale issue isn't applied.
    expect(applyBrandFix(fixed, issues[1] as (typeof issues)[number])).toBeNull();
  });
});

describe("entries", () => {
  const field = (
    apiId: string,
    type: FieldDef["type"],
    extra: Partial<FieldDef> = {},
  ): FieldDef => ({
    id: `fld_${apiId}`,
    apiId,
    displayName: apiId,
    type,
    list: false,
    required: false,
    unique: false,
    localized: false,
    visibility: "readWrite",
    filterable: false,
    searchable: false,
    ...extra,
  });
  const seo: ModelDef = {
    id: "mdl_seo",
    apiId: "Seo",
    pluralApiId: "Seos",
    displayName: "SEO",
    kind: "component",
    fields: [field("metaTitle", "string")],
  };
  const post: ModelDef = {
    id: "mdl_post",
    apiId: "Post",
    pluralApiId: "Posts",
    displayName: "Post",
    kind: "model",
    fields: [
      field("title", "string"),
      field("slug", "slug"),
      field("blocks", "component", { list: true, config: { allowedComponentIds: ["mdl_seo"] } }),
    ],
  };
  const snapshot: SchemaSnapshot = { models: [post, seo], enumerations: [] };
  const linter = createBrandLinter(
    kit({ bannedTerms: [{ term: "utilize", replacement: "use" }] }),
    "en",
  );

  it("lints text fields and components by path, and fixes along the path", () => {
    const data = {
      title: "We utilize",
      slug: "utilize",
      blocks: [
        { key: "a", component: "Seo", data: { metaTitle: "Fine" } },
        { key: "b", component: "Seo", data: { metaTitle: "utilize it" } },
      ],
    };
    const issues = lintEntry(post, snapshot, data, linter);
    expect(issues.map(({ path, field: top, text }) => ({ path, top, text }))).toEqual([
      { path: "title", top: "title", text: "utilize" },
      { path: "blocks[1].metaTitle", top: "blocks", text: "utilize" },
    ]);
    const fix = applyEntryBrandFix(data, issues[1] as (typeof issues)[number]);
    expect(fix).toEqual({
      apiId: "blocks",
      value: [data.blocks[0], { key: "b", component: "Seo", data: { metaTitle: "use it" } }],
    });
    expect(data.blocks[1]?.data.metaTitle).toBe("utilize it");
  });
});
