import { describe, expect, it } from "vitest";
import { blogSnapshot, field, postModel } from "./__fixtures__/blog";
import { applyOps, SchemaError } from "./applyOps";
import { assetRuleProblem } from "./assetRules";
import { colorValue } from "./colors";
import { diffSchemas } from "./diff";
import { toStored } from "./entryData";
import { pathSegment } from "./hierarchy";
import type { FieldPatch, SchemaOp } from "./ops";
import { lintSchema } from "./schemaLint";
import type { FieldDef, SchemaSnapshot } from "./schemaTypes";
import {
  renderSlugTemplate,
  slugTemplateFromApiIds,
  slugTemplatePieces,
  slugTemplateToApiIds,
} from "./slugTemplate";
import { validateEntryData } from "./validateEntry";

/** The messages applyOps rejects `ops` with (none when it accepts them). */
function issuesOf(snapshot: SchemaSnapshot, ops: SchemaOp[]): string[] {
  try {
    applyOps(snapshot, ops);
    return [];
  } catch (error) {
    if (error instanceof SchemaError) return error.issues.map((issue) => issue.message);
    throw error;
  }
}

const addToPost = (fieldDef: FieldDef): SchemaOp[] => [
  { op: "addField", modelId: "mdl_post", field: fieldDef },
];

const category = {
  id: "mdl_cat",
  apiId: "Section",
  pluralApiId: "Sections",
  displayName: "Section",
  kind: "model" as const,
  fields: [
    field({ id: "fld_cat_name", apiId: "name", type: "string" }),
    field({ id: "fld_cat_slug", apiId: "slug", type: "slug" }),
  ],
};

/** The blog, with Post.section referencing a Category model and a templated `path` slug. */
const withTemplate: SchemaSnapshot = applyOps(blogSnapshot, [
  { op: "createModel", model: category },
  {
    op: "addField",
    modelId: "mdl_post",
    field: field({
      id: "fld_post_section",
      apiId: "section",
      type: "reference",
      config: { allowedModelIds: ["mdl_cat"] },
    }),
  },
  {
    op: "addField",
    modelId: "mdl_post",
    field: field({
      id: "fld_post_path",
      apiId: "path",
      type: "slug",
      config: { slugTemplate: "{fld_post_section.fld_cat_slug}/{fld_post_title}" },
    }),
  },
]);
const post = withTemplate.models.find((model) => model.id === "mdl_post") ?? postModel;

describe("slug templates (FT-04)", () => {
  it("converts between the apiId form people write and the stored id form", () => {
    expect(slugTemplateFromApiIds(post, withTemplate, "blog/{section.slug}/{title}")).toEqual({
      template: "blog/{fld_post_section.fld_cat_slug}/{fld_post_title}",
    });
    expect(
      slugTemplateToApiIds(post, withTemplate, "{fld_post_section.fld_cat_slug}/{fld_post_title}"),
    ).toBe("{section.slug}/{title}");
    expect(slugTemplateFromApiIds(post, withTemplate, "{section.nope}")).toEqual({
      problem: "{section.nope} names a field that doesn't exist in Section",
    });
  });

  it("renders through references, slugifying each value and keeping path segments", () => {
    const pieces = slugTemplatePieces(
      post,
      withTemplate,
      "{fld_post_section.fld_cat_slug}/{fld_post_title}",
    );
    if ("problem" in pieces) throw new Error(pieces.problem);
    const values: Record<string, unknown> = { slug: "guides/how-to", title: "Héllo, World!" };
    const render = () =>
      renderSlugTemplate(pieces, (chain) => values[chain[chain.length - 1]?.apiId ?? ""]);
    expect(render()).toBe("guides/how-to/hello-world");
    values.slug = undefined;
    expect(render()).toBeNull();
  });

  it("rejects templates that read lists, follow non-references or read the slug itself", () => {
    const slugWith = (slugTemplate: string) =>
      issuesOf(withTemplate, [
        {
          op: "updateField",
          modelId: "mdl_post",
          fieldId: "fld_post_path",
          patch: { config: { slugTemplate } },
        },
      ]);
    expect(slugWith("{fld_post_tags}")).toEqual([
      "{fld_post_tags} reads a list field; a slug template reads single text, number, enum or date fields",
    ]);
    expect(slugWith("{fld_post_title.fld_cat_slug}")).toEqual([
      "{fld_post_title.fld_cat_slug}: only a single reference to one model can be followed in a slug template",
    ]);
    expect(slugWith("{fld_post_path}")).toEqual(["A slug template can't read the slug itself"]);
    expect(slugWith("{fld_post_title")).toEqual(['A slug template has a "{" without its "}"']);
  });

  it("blocks deleting a field a template reads", () => {
    expect(
      issuesOf(withTemplate, [{ op: "deleteField", modelId: "mdl_cat", fieldId: "fld_cat_slug" }]),
    ).toEqual(["{fld_post_section.fld_cat_slug} names a field that doesn't exist in Section"]);
  });

  it("accepts slugs with path segments", () => {
    const slug = (value: string) =>
      validateEntryData(post, withTemplate, { path: value }, { mode: "draft" }).ok;
    expect(slug("news/hello-world")).toBe(true);
    expect(slug("news//hello")).toBe(false);
    expect(slug("/news")).toBe(false);
  });
});

describe("JSON Schema validation (FT-09)", () => {
  const schema = JSON.stringify({
    $schema: "https://json-schema.org/draft/2020-12/schema",
    type: "object",
    required: ["name"],
    properties: { name: { type: "string" }, tags: { type: "array", items: { type: "string" } } },
    additionalProperties: false,
  });
  const settings = field({
    id: "fld_post_settings",
    apiId: "settings",
    type: "json",
    config: { jsonSchema: schema },
  });
  const snapshot = applyOps(blogSnapshot, addToPost(settings));
  const model = snapshot.models.find((candidate) => candidate.id === "mdl_post") ?? postModel;
  const errorsOf = (value: unknown, mode: "draft" | "publish" = "draft") => {
    const result = validateEntryData(model, snapshot, { settings: value }, { mode });
    return result.ok ? [] : result.errors.filter((error) => error.code === "jsonSchema");
  };

  it("reports each failing place with an entry path, in draft and publish", () => {
    expect(errorsOf({ name: "a", tags: ["x"] })).toEqual([]);
    const errors = errorsOf({ tags: ["x", 2], extra: true });
    expect(errors.map((error) => error.path).sort()).toEqual([
      "settings",
      "settings.extra",
      "settings.tags[1]",
    ]);
    expect(errors.find((error) => error.path === "settings.tags[1]")?.message).toBe(
      'settings (tags[1]): the value type "number" is invalid. Expected "string"',
    );
    expect(errorsOf({}, "publish").map((error) => error.path)).toEqual(["settings"]);
  });

  it("rejects a schema that isn't usable", () => {
    expect(
      issuesOf(
        blogSnapshot,
        addToPost({ ...settings, config: { jsonSchema: '{"$ref": "#/$defs/missing"}' } }),
      )[0],
    ).toMatch(/^The JSON Schema can't be used: Unresolved \$ref/);
    expect(issuesOf(blogSnapshot, addToPost({ ...settings, config: { jsonSchema: "{" } }))).toEqual(
      ["The JSON Schema isn't valid JSON"],
    );
    expect(
      issuesOf(
        blogSnapshot,
        addToPost({ ...settings, type: "string", config: { jsonSchema: "{}" } }),
      ),
    ).toEqual(["Only JSON fields have a JSON Schema"]);
  });
});

describe("color formats (FT-10)", () => {
  it("reads a hex color as hex, rgba and css", () => {
    expect(colorValue("#1E293B")).toEqual({
      hex: "#1e293b",
      rgba: { r: 30, g: 41, b: 59, a: 1 },
      css: "rgb(30 41 59)",
    });
    expect(colorValue("#1e293b80")).toEqual({
      hex: "#1e293b80",
      rgba: { r: 30, g: 41, b: 59, a: 0.502 },
      css: "rgb(30 41 59 / 0.502)",
    });
    expect(colorValue("red")).toBeNull();
  });

  it("takes a color object back on write, as its hex", () => {
    const accent = field({ id: "fld_post_accent", apiId: "accent", type: "color" });
    const snapshot = applyOps(blogSnapshot, addToPost(accent));
    const model = snapshot.models.find((candidate) => candidate.id === "mdl_post") ?? postModel;
    const written = colorValue("#1e293b");
    expect(validateEntryData(model, snapshot, { accent: written }, { mode: "draft" }).ok).toBe(
      true,
    );
    expect(toStored(model, snapshot, { accent: written })).toEqual({ fld_post_accent: "#1e293b" });
    expect(validateEntryData(model, snapshot, { accent: { r: 1 } }, { mode: "draft" }).ok).toBe(
      false,
    );
  });
});

describe("code fields (FT-19)", () => {
  const code = field({
    id: "fld_post_code",
    apiId: "snippet",
    type: "code",
    searchable: true,
    validations: { maxLength: 10 },
    config: { codeLanguage: "typescript" },
  });

  it("are searchable text with a known language", () => {
    const snapshot = applyOps(blogSnapshot, addToPost(code));
    const model = snapshot.models.find((candidate) => candidate.id === "mdl_post") ?? postModel;
    const check = (snippet: unknown) =>
      validateEntryData(model, snapshot, { snippet }, { mode: "draft" });
    expect(check("let a = 1").ok).toBe(true);
    expect(check(42)).toMatchObject({ ok: false, errors: [{ code: "type" }] });
    expect(check("const tooLong = 1")).toMatchObject({
      ok: false,
      errors: [{ code: "maxLength" }],
    });
    expect(
      issuesOf(blogSnapshot, addToPost({ ...code, config: { codeLanguage: "cobol" } }))[0],
    ).toMatch(/^"cobol" isn't a code language/);
  });
});

describe("asset rules (FS-03/FT-16)", () => {
  const rules = { maxBytes: 2_000_000, minWidth: 1200, aspectRatio: "16:9" };

  it("checks size, dimensions and aspect ratio", () => {
    expect(assetRuleProblem(rules, { size: 1_000, width: 1920, height: 1080 })).toBeUndefined();
    expect(assetRuleProblem(rules, { size: 3_000_000, width: 1920, height: 1080 })).toBe(
      "is 3 MB; the maximum is 2 MB",
    );
    expect(assetRuleProblem(rules, { size: 1_000, width: 800, height: 450 })).toBe(
      "is 800×450; it must be at least 1200 pixels wide",
    );
    expect(assetRuleProblem(rules, { size: 1_000, width: 1200, height: 1200 })).toBe(
      "is 1200×1200; its aspect ratio must be 16:9",
    );
    expect(assetRuleProblem(rules, { size: 1_000 })).toBe(
      "has no dimensions; the field takes images of a given size",
    );
    expect(assetRuleProblem({ maxBytes: 10 }, { size: 5 })).toBeUndefined();
  });

  it("rejects malformed rules and rules on other types", () => {
    const cover = field({ id: "fld_post_cover", apiId: "cover", type: "asset" });
    expect(
      issuesOf(
        blogSnapshot,
        addToPost({
          ...cover,
          config: { assetRules: { minWidth: 10, maxWidth: 5, aspectRatio: "wide" } },
        }),
      ),
    ).toEqual([
      "The minimum width is larger than the maximum",
      '"wide" isn\'t an aspect ratio like 16:9',
    ]);
    expect(
      issuesOf(blogSnapshot, addToPost({ ...cover, type: "string", config: { assetRules: {} } })),
    ).toEqual(["Only asset fields and rich text fields embedding assets have asset rules"]);
  });
});

describe("migration values (FS-05)", () => {
  const makeRequired = (migrationValue: unknown, fieldId = "fld_post_rating"): SchemaOp[] => [
    {
      op: "updateField",
      modelId: "mdl_post",
      fieldId,
      patch: { required: true },
      migrationValue,
    },
  ];

  it("must fit the field it fills", () => {
    expect(issuesOf(blogSnapshot, makeRequired(3))).toEqual([]);
    expect(issuesOf(blogSnapshot, makeRequired(9))).toEqual([
      "The migration value doesn't fit the field: rating must be at most 5",
    ]);
    expect(issuesOf(blogSnapshot, makeRequired(""))).toEqual(["A migration value can't be empty"]);
    expect(issuesOf(blogSnapshot, makeRequired("news", "fld_post_category"))).toEqual([]);
    expect(issuesOf(blogSnapshot, makeRequired("weather", "fld_post_category"))[0]).toMatch(
      /^The migration value doesn't fit the field: category must be one of/,
    );
  });

  it("only fills fields that end up required, of models, holding storable values", () => {
    expect(
      issuesOf(blogSnapshot, [
        {
          op: "updateField",
          modelId: "mdl_post",
          fieldId: "fld_post_rating",
          patch: {},
          migrationValue: 3,
        },
      ]),
    ).toEqual([
      "A migration value fills existing entries when a field becomes required; make it required",
    ]);
    expect(
      issuesOf(blogSnapshot, [
        {
          op: "updateField",
          modelId: "mdl_seo",
          fieldId: "fld_seo_title",
          patch: { required: true },
          migrationValue: "x",
        },
      ]),
    ).toEqual([
      "Fields of components can't take a migration value: their items live inside other entries",
    ]);
  });

  it("isn't part of the schema, so diffs never carry it", () => {
    const after = applyOps(blogSnapshot, makeRequired(3));
    const ops = diffSchemas(blogSnapshot, after);
    expect(ops).toEqual([
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_rating",
        patch: { required: true },
      },
    ]);
  });
});

describe("deprecation (FS-08)", () => {
  it("needs the flag for a reason, and flags deprecated fields entries still depend on", () => {
    const deprecate = (patch: FieldPatch) =>
      issuesOf(blogSnapshot, [
        { op: "updateField", modelId: "mdl_post", fieldId: "fld_post_title", patch },
      ]);
    expect(deprecate({ deprecationReason: "Use headline" })).toEqual([
      "Only a deprecated field has a deprecation reason",
    ]);
    expect(deprecate({ deprecated: true, deprecationReason: "Use headline" })).toEqual([]);

    const snapshot = applyOps(blogSnapshot, [
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_title",
        patch: { deprecated: true },
      },
    ]);
    const finding = lintSchema(snapshot).find((item) => item.rule === "deprecated-in-use");
    expect(finding?.message).toBe(
      "Post.title is deprecated, but it's required to publish; it's the title field; Post.slug is built or shown from it",
    );
    expect(finding?.fix?.ops).toEqual([
      {
        op: "updateField",
        modelId: "mdl_post",
        fieldId: "fld_post_title",
        patch: { required: false },
      },
    ]);
  });
});

describe("path slugs in hierarchical models", () => {
  it("are flagged: the hierarchy builds the path from each slug's last segment", () => {
    const hierarchical = (slugTemplate: string) =>
      lintSchema(
        applyOps(blogSnapshot, [
          { op: "updateModel", modelId: "mdl_post", patch: { hierarchical: true } },
          {
            op: "updateField",
            modelId: "mdl_post",
            fieldId: "fld_post_slug",
            patch: { config: { slugTemplate } },
          },
        ]),
      ).filter((item) => item.rule === "slug-path-in-hierarchy");
    expect(hierarchical("posts/{fld_post_title}")).toEqual([
      expect.objectContaining({ severity: "warning", target: "Post.slug" }),
    ]);
    expect(hierarchical("{fld_post_title}")).toEqual([]);
    expect(pathSegment("guides/install")).toBe("install");
    expect(pathSegment("install")).toBe("install");
  });
});
