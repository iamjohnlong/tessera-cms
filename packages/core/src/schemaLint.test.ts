import { describe, expect, it } from "vitest";
import { blogSnapshot, field, postModel, seoComponent } from "./__fixtures__/blog";
import { applyOps } from "./applyOps";
import { lintSchema, lintSummary, type SchemaLintRule } from "./schemaLint";
import type { ModelDef, SchemaSnapshot } from "./schemaTypes";

const rulesOf = (snapshot: SchemaSnapshot, counts?: Record<string, number>) =>
  lintSchema(snapshot, counts ? { entryCounts: counts } : {}).map(
    (finding) => `${finding.rule} ${finding.target}`,
  );

const withModels = (...models: ModelDef[]): SchemaSnapshot => ({
  ...blogSnapshot,
  models: [...blogSnapshot.models, ...models],
});

const model = (apiId: string, overrides: Partial<ModelDef> = {}): ModelDef => ({
  id: `mdl_${apiId.toLowerCase()}`,
  apiId,
  pluralApiId: `${apiId}s`,
  displayName: apiId,
  kind: "model",
  fields: [field({ id: `fld_${apiId.toLowerCase()}_name`, apiId: "name", type: "string" })],
  titleFieldId: `fld_${apiId.toLowerCase()}_name`,
  ...overrides,
});

describe("lintSchema", () => {
  it("flags a model without a title field and offers the first string field", () => {
    const untitled = model("Tag", { titleFieldId: undefined });
    const finding = lintSchema(withModels(untitled)).find((f) => f.rule === "missing-title");
    expect(finding).toMatchObject({ target: "Tag", severity: "warning" });
    expect(finding?.fix?.ops).toEqual([
      { op: "updateModel", modelId: "mdl_tag", patch: { titleFieldId: "fld_tag_name" } },
    ]);
  });

  it("flags components nested more than three levels deep", () => {
    const chain = ["A", "B", "C", "D"].map((apiId, index, all) =>
      model(apiId, {
        kind: "component",
        titleFieldId: undefined,
        fields: all[index + 1]
          ? [
              field({
                id: `fld_${apiId}_child`,
                apiId: "child",
                type: "component",
                config: { allowedComponentIds: [`mdl_${all[index + 1]?.toLowerCase()}`] },
              }),
            ]
          : [field({ id: `fld_${apiId}_text`, apiId: "text", type: "string" })],
      }),
    );
    const page = model("Page", {
      fields: [
        field({ id: "fld_page_name", apiId: "name", type: "string" }),
        field({
          id: "fld_page_a",
          apiId: "a",
          type: "component",
          config: { allowedComponentIds: ["mdl_a"] },
        }),
      ],
      titleFieldId: "fld_page_name",
    });
    const findings = lintSchema(withModels(...chain, page));
    expect(findings.find((f) => f.rule === "deep-nesting")?.message).toBe(
      "Page nests components 4 levels deep (Page → A → B → C → D)",
    );
  });

  it("suggests indexing slugs always, and other filter types on large models only", () => {
    const shop = model("Product", {
      fields: [
        field({ id: "fld_p_name", apiId: "name", type: "string" }),
        field({ id: "fld_p_slug", apiId: "slug", type: "slug" }),
        field({ id: "fld_p_sale", apiId: "onSale", type: "boolean" }),
      ],
      titleFieldId: "fld_p_name",
    });
    expect(rulesOf(withModels(shop))).toContain("filterable-candidate Product.slug");
    expect(rulesOf(withModels(shop))).not.toContain("filterable-candidate Product.onSale");
    expect(rulesOf(withModels(shop), { mdl_product: 2000 })).toContain(
      "filterable-candidate Product.onSale",
    );
  });

  it("flags unique fields that aren't identifiers, and localized unique fields", () => {
    const named = model("Brand", {
      fields: [
        field({ id: "fld_b_name", apiId: "name", type: "string", unique: true, filterable: true }),
        field({ id: "fld_b_sku", apiId: "sku", type: "string", unique: true, filterable: true }),
        field({
          id: "fld_b_slug",
          apiId: "slug",
          type: "slug",
          unique: true,
          filterable: true,
          localized: true,
        }),
      ],
      titleFieldId: "fld_b_name",
    });
    const rules = rulesOf(withModels(named));
    expect(rules).toContain("unique-semantics Brand.name");
    expect(rules).not.toContain("unique-semantics Brand.sku");
    expect(rules).toContain("localized-unique Brand.slug");
  });

  it("flags unused components and enumerations", () => {
    const orphan = model("Banner", { kind: "component", titleFieldId: undefined });
    const unusedEnum = {
      id: "enm_size",
      apiId: "Size",
      displayName: "Size",
      values: [{ id: "val_s", apiId: "small", displayName: "Small" }],
    };
    const snapshot = {
      ...withModels(orphan),
      enumerations: [...blogSnapshot.enumerations, unusedEnum],
    };
    const rules = rulesOf(snapshot);
    expect(rules).toContain("unused-component Banner");
    expect(rules).toContain("unused-enumeration Size");
    expect(rules).not.toContain("unused-component Seo");
    expect(rules).not.toContain("unused-enumeration Category");
  });

  it("flags one-way references, wide models and inconsistent names", () => {
    const wide = model("Wide_thing", {
      pluralApiId: "Wide_things",
      fields: Array.from({ length: 61 }, (_, index) =>
        field({
          id: `fld_w${index}`,
          apiId: index === 0 ? "Title_text" : `f${index}`,
          type: "int",
        }),
      ),
      titleFieldId: undefined,
    });
    const rules = rulesOf(withModels(wide));
    expect(rules).toContain("one-way-reference Post.author");
    expect(rules).toContain("wide-model Wide_thing");
    expect(rules).toContain("naming Wide_thing");
    expect(rules).toContain("naming Wide_thing.Title_text");
    const rename = lintSchema(withModels(wide)).find(
      (f) => f.rule === "naming" && f.target === "Wide_thing.Title_text",
    );
    expect(rename?.fix?.ops).toEqual([
      {
        op: "updateField",
        modelId: "mdl_wide_thing",
        fieldId: "fld_w0",
        patch: { apiId: "titleText" },
      },
    ]);
  });

  it("suggests letting rich text embed the models a model references", () => {
    const finding = lintSchema(blogSnapshot).find((f) => f.rule === "rich-text-embeds");
    expect(finding?.target).toBe("Post.body");
    expect(finding?.fix?.ops[0]).toMatchObject({
      op: "updateField",
      fieldId: "fld_post_body",
      patch: { config: { allowedModelIds: ["mdl_author"] } },
    });
  });

  it("notes required fields without initial values only on models with entries", () => {
    expect(rulesOf(blogSnapshot)).not.toContain("required-without-initial Post");
    expect(rulesOf(blogSnapshot, { mdl_post: 3 })).toContain("required-without-initial Post");
  });

  it("reports a required hidden field as an error, first", () => {
    const hidden = model("Secret", {
      fields: [
        field({ id: "fld_s_name", apiId: "name", type: "string" }),
        field({
          id: "fld_s_code",
          apiId: "code",
          type: "string",
          required: true,
          visibility: "hidden",
        }),
      ],
      titleFieldId: "fld_s_name",
    });
    const findings = lintSchema(withModels(hidden));
    expect(findings[0]).toMatchObject({
      rule: "required-not-editable",
      severity: "error",
      target: "Secret.code",
    });
    expect(lintSummary(findings).error).toBe(1);
  });

  it("flags conditions on fields editors can't set, and redundant required-when", () => {
    const form = model("Form", {
      fields: [
        field({ id: "fld_f_name", apiId: "name", type: "string" }),
        field({ id: "fld_f_mode", apiId: "mode", type: "string", visibility: "apiOnly" }),
        field({
          id: "fld_f_extra",
          apiId: "extra",
          type: "string",
          required: true,
          config: {
            showWhen: { match: "all", rules: [{ fieldId: "fld_f_mode", op: "eq", value: "x" }] },
            requiredWhen: { match: "all", rules: [{ fieldId: "fld_f_name", op: "isNotEmpty" }] },
          },
        }),
      ],
      titleFieldId: "fld_f_name",
    });
    const rules = rulesOf(withModels(form));
    expect(rules).toContain("condition-not-editable Form.extra");
    expect(rules).toContain("condition-redundant Form.extra");
  });

  it("only offers fixes that apply, and every fix applies on its own", () => {
    const untitled = model("Tag", { titleFieldId: undefined });
    const orphan = model("Banner", { kind: "component", titleFieldId: undefined });
    const snapshot = withModels(untitled, orphan);
    const findings = lintSchema(snapshot, { entryCounts: { mdl_post: 900 } });
    const fixes = findings.flatMap((finding) => (finding.fix ? [finding.fix] : []));
    expect(fixes.length).toBeGreaterThanOrEqual(3);
    for (const fix of fixes) expect(() => applyOps(snapshot, fix.ops)).not.toThrow();
  });

  it("is quiet on a tidy schema", () => {
    const tidyPost: ModelDef = {
      ...postModel,
      fields: postModel.fields.map((f) =>
        f.id === "fld_post_body" ? { ...f, config: { allowedModelIds: ["mdl_author"] } } : f,
      ),
    };
    const author: ModelDef = {
      ...(blogSnapshot.models[1] as ModelDef),
      fields: [
        ...(blogSnapshot.models[1] as ModelDef).fields,
        field({
          id: "fld_author_posts",
          apiId: "posts",
          type: "reference",
          list: true,
          config: { allowedModelIds: ["mdl_post"] },
        }),
      ],
    };
    const tidy: SchemaSnapshot = { ...blogSnapshot, models: [seoComponent, author, tidyPost] };
    const rules: SchemaLintRule[] = lintSchema(tidy).map((finding) => finding.rule);
    expect(rules).toEqual([]);
  });
});
