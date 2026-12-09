import { describe, expect, it } from "vitest";
import { blogSnapshot, categoryEnum, field, postModel } from "./__fixtures__/blog";
import { applyOps, SchemaError, type SchemaIssue } from "./applyOps";
import { type FieldCondition, fieldConditionStates } from "./conditions";
import { diffSchemas } from "./diff";
import type { SchemaOp } from "./ops";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";
import { validateEntryData } from "./validateEntry";

const when = (rules: FieldCondition["rules"], match: "all" | "any" = "all"): FieldCondition => ({
  match,
  rules,
});

/** An event-ish model: `type` (enum), `videoUrl` shown for videos, `endDate` required for events. */
const kindEnum = {
  id: "enm_kind",
  apiId: "Kind",
  displayName: "Kind",
  values: [
    { id: "val_article", apiId: "article", displayName: "Article" },
    { id: "val_video", apiId: "video", displayName: "Video" },
    { id: "val_event", apiId: "event", displayName: "Event" },
  ],
};

const itemModel: ModelDef = {
  id: "mdl_item",
  apiId: "Item",
  pluralApiId: "Items",
  displayName: "Item",
  kind: "model",
  fields: [
    field({ id: "fld_kind", apiId: "kind", type: "enum", config: { enumerationId: "enm_kind" } }),
    field({ id: "fld_is_event", apiId: "isEvent", type: "boolean" }),
    field({
      id: "fld_video",
      apiId: "videoUrl",
      type: "url",
      validations: { maxLength: 30 },
      config: { showWhen: when([{ fieldId: "fld_kind", op: "eq", value: "video" }]) },
    }),
    field({
      id: "fld_caption",
      apiId: "caption",
      type: "string",
      required: true,
      config: { showWhen: when([{ fieldId: "fld_video", op: "isNotEmpty" }]) },
    }),
    field({
      id: "fld_end",
      apiId: "endDate",
      type: "date",
      config: { requiredWhen: when([{ fieldId: "fld_is_event", op: "eq", value: true }]) },
    }),
  ],
};

const schema: SchemaSnapshot = { models: [itemModel], enumerations: [kindEnum] };

function issuesOf(snapshot: SchemaSnapshot, ops: SchemaOp[]): SchemaIssue[] {
  try {
    applyOps(snapshot, ops);
  } catch (error) {
    if (error instanceof SchemaError) return error.issues;
    throw error;
  }
  throw new Error("expected applyOps to reject the ops");
}

/** Sets the conditions of one field of Item. */
const withConfig = (fieldId: string, config: FieldDef["config"]): SchemaOp => ({
  op: "updateField",
  modelId: "mdl_item",
  fieldId,
  patch: { config: config ?? null },
});

describe("fieldConditionStates", () => {
  it("shows a field only while its condition holds", () => {
    expect(fieldConditionStates(itemModel, { kind: "video" }).videoUrl?.visible).toBe(true);
    expect(fieldConditionStates(itemModel, { kind: "article" }).videoUrl?.visible).toBe(false);
    expect(fieldConditionStates(itemModel, {}).videoUrl?.visible).toBe(false);
  });

  it("hides fields that depend on a hidden field, even when it still has a value", () => {
    const states = fieldConditionStates(itemModel, {
      kind: "article",
      videoUrl: "https://v.example",
    });
    expect(states.videoUrl?.visible).toBe(false);
    expect(states.caption).toEqual({ visible: false, required: false });
  });

  it("requires a field when its requiredWhen holds", () => {
    expect(fieldConditionStates(itemModel, { isEvent: true }).endDate?.required).toBe(true);
    expect(fieldConditionStates(itemModel, { isEvent: false }).endDate?.required).toBe(false);
  });

  it("evaluates not, in, isEmpty, list values and any", () => {
    const model: ModelDef = {
      ...itemModel,
      fields: [
        field({ id: "fld_a", apiId: "a", type: "string" }),
        field({ id: "fld_tags", apiId: "tags", type: "string", list: true }),
        field({
          id: "fld_b",
          apiId: "b",
          type: "string",
          config: {
            showWhen: when(
              [
                { fieldId: "fld_a", op: "in", value: ["x", "y"] },
                { fieldId: "fld_tags", op: "eq", value: "featured" },
              ],
              "any",
            ),
          },
        }),
        field({
          id: "fld_c",
          apiId: "c",
          type: "string",
          config: { showWhen: when([{ fieldId: "fld_a", op: "not", value: "x" }]) },
        }),
        field({
          id: "fld_d",
          apiId: "d",
          type: "string",
          config: { showWhen: when([{ fieldId: "fld_a", op: "isEmpty" }]) },
        }),
      ],
    };
    expect(fieldConditionStates(model, { a: "y" }).b?.visible).toBe(true);
    expect(fieldConditionStates(model, { a: "z", tags: ["featured"] }).b?.visible).toBe(true);
    expect(fieldConditionStates(model, { a: "z", tags: ["other"] }).b?.visible).toBe(false);
    expect(fieldConditionStates(model, { a: "x" }).c?.visible).toBe(false);
    expect(fieldConditionStates(model, {}).c?.visible).toBe(true);
    expect(fieldConditionStates(model, { a: "" }).d?.visible).toBe(true);
    expect(fieldConditionStates(model, { a: "q" }).d?.visible).toBe(false);
  });
});

describe("validateEntryData with conditions", () => {
  it("enforces requiredWhen in publish mode only", () => {
    const data = { kind: "article", isEvent: true };
    expect(validateEntryData(itemModel, schema, data, { mode: "draft" })).toEqual({ ok: true });
    expect(validateEntryData(itemModel, schema, data, { mode: "publish" })).toEqual({
      ok: false,
      errors: [expect.objectContaining({ path: "endDate", code: "required" })],
    });
  });

  it("doesn't validate or require hidden fields, but keeps checking their shape", () => {
    const tooLong = "https://example.com/a-very-long-video-url";
    expect(
      validateEntryData(
        itemModel,
        schema,
        { kind: "article", videoUrl: tooLong },
        { mode: "publish" },
      ),
    ).toEqual({ ok: true });
    expect(
      validateEntryData(
        itemModel,
        schema,
        { kind: "video", videoUrl: tooLong },
        { mode: "publish" },
      ),
    ).toEqual({
      ok: false,
      errors: [
        expect.objectContaining({ path: "videoUrl", code: "maxLength" }),
        expect.objectContaining({ path: "caption", code: "required" }),
      ],
    });
    expect(
      validateEntryData(itemModel, schema, { kind: "article", videoUrl: 42 }, { mode: "draft" }),
    ).toEqual({ ok: false, errors: [expect.objectContaining({ path: "videoUrl", code: "type" })] });
  });

  it("evaluates a component's conditions on its sibling fields", () => {
    const cta: ModelDef = {
      id: "mdl_cta",
      apiId: "Cta",
      pluralApiId: "Ctas",
      displayName: "CTA",
      kind: "component",
      fields: [
        field({ id: "fld_cta_external", apiId: "external", type: "boolean" }),
        field({
          id: "fld_cta_url",
          apiId: "url",
          type: "url",
          config: { requiredWhen: when([{ fieldId: "fld_cta_external", op: "eq", value: true }]) },
        }),
      ],
    };
    const page: ModelDef = {
      ...itemModel,
      id: "mdl_page",
      apiId: "Page",
      pluralApiId: "Pages",
      fields: [
        field({
          id: "fld_page_cta",
          apiId: "cta",
          type: "component",
          config: { allowedComponentIds: ["mdl_cta"] },
        }),
      ],
    };
    const snapshot = { models: [cta, page], enumerations: [] };
    const result = validateEntryData(
      page,
      snapshot,
      { cta: { component: "Cta", data: { external: true } } },
      { mode: "publish" },
    );
    expect(result).toEqual({
      ok: false,
      errors: [expect.objectContaining({ path: "cta.url", code: "required" })],
    });
  });
});

describe("applyOps condition invariants", () => {
  it("accepts the conditional model", () => {
    expect(
      applyOps({ models: [], enumerations: [] }, [
        { op: "createEnumeration", enumeration: kindEnum },
        { op: "createModel", model: itemModel },
      ]),
    ).toEqual(schema);
  });

  it("rejects a rule on a missing field", () => {
    const issues = issuesOf(schema, [
      withConfig("fld_end", { showWhen: when([{ fieldId: "fld_nope", op: "isEmpty" }]) }),
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({ message: 'Field "fld_nope" doesn\'t exist in "Item"' }),
    );
  });

  it("rejects a field depending on itself", () => {
    const issues = issuesOf(schema, [
      withConfig("fld_end", { showWhen: when([{ fieldId: "fld_end", op: "isEmpty" }]) }),
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({ message: '"endDate" can\'t depend on itself' }),
    );
  });

  it("rejects conditions that depend on each other in a loop", () => {
    const issues = issuesOf(schema, [
      withConfig("fld_is_event", { showWhen: when([{ fieldId: "fld_caption", op: "isEmpty" }]) }),
      withConfig("fld_kind", {
        enumerationId: "enm_kind",
        requiredWhen: when([{ fieldId: "fld_is_event", op: "eq", value: true }]),
      }),
      withConfig("fld_video", {
        showWhen: when([{ fieldId: "fld_kind", op: "eq", value: "video" }]),
      }),
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({
        message: expect.stringContaining("Conditions depend on each other in a loop"),
      }),
    );
  });

  it("rejects operators and values that don't fit the field", () => {
    const issues = issuesOf(schema, [
      withConfig("fld_end", {
        showWhen: when([
          { fieldId: "fld_kind", op: "eq", value: "podcast" },
          { fieldId: "fld_is_event", op: "in", value: [] },
          { fieldId: "fld_video", op: "eq", value: 3 },
        ]),
      }),
    ]);
    expect(issues.map((issue) => issue.message)).toEqual(
      expect.arrayContaining([
        '"podcast" isn\'t a value of enumeration "Kind"',
        '"in" needs a list of values for "isEvent"',
        '"videoUrl" is compared with a string value',
      ]),
    );
    const onRichText = issuesOf(blogSnapshot, [
      {
        op: "updateField",
        modelId: postModel.id,
        fieldId: "fld_post_rating",
        patch: {
          config: { showWhen: when([{ fieldId: "fld_post_body", op: "eq", value: "x" }]) },
        },
      },
    ]);
    expect(onRichText).toContainEqual(
      expect.objectContaining({
        message: '"eq" can\'t compare richText field "body"; use isEmpty or isNotEmpty',
      }),
    );
  });

  it("drops rules on a deleted field", () => {
    const next = applyOps(schema, [
      { op: "deleteField", modelId: "mdl_item", fieldId: "fld_is_event" },
    ]);
    const endDate = next.models[0]?.fields.find((f) => f.id === "fld_end");
    expect(endDate?.config).toEqual({});
  });

  it("follows renamed enumeration values", () => {
    const next = applyOps(schema, [
      {
        op: "updateEnumeration",
        enumerationId: "enm_kind",
        patch: {
          values: kindEnum.values.map((value) =>
            value.id === "val_video" ? { ...value, apiId: "clip" } : value,
          ),
        },
      },
    ]);
    const video = next.models[0]?.fields.find((f) => f.id === "fld_video");
    expect(video?.config?.showWhen?.rules[0]?.value).toBe("clip");
  });

  it("rejects a removed enumeration value a condition still compares with", () => {
    const issues = issuesOf(schema, [
      {
        op: "updateEnumeration",
        enumerationId: "enm_kind",
        patch: { values: kindEnum.values.filter((value) => value.id !== "val_video") },
      },
    ]);
    expect(issues).toContainEqual(
      expect.objectContaining({ message: '"video" isn\'t a value of enumeration "Kind"' }),
    );
  });
});

describe("diffSchemas with conditions", () => {
  it("round-trips adding, changing and removing conditions", () => {
    const start: SchemaSnapshot = {
      models: [{ ...itemModel, fields: itemModel.fields.map(({ config, ...rest }) => rest) }],
      enumerations: [kindEnum],
    };
    const withEnumConfig = {
      ...start,
      models: [
        {
          ...itemModel,
          fields: itemModel.fields.map((f) =>
            f.id === "fld_kind" ? { ...f, config: { enumerationId: "enm_kind" } } : f,
          ),
        },
      ],
    };
    const base = applyOps(start, diffSchemas(start, withEnumConfig));
    expect(applyOps(base, diffSchemas(base, schema))).toEqual(schema);
    expect(applyOps(schema, diffSchemas(schema, base))).toEqual(base);
  });

  it("round-trips a new model whose conditions name its own new fields", () => {
    const blogWithItem: SchemaSnapshot = {
      models: [...blogSnapshot.models, itemModel],
      enumerations: [categoryEnum, kindEnum],
    };
    const result = applyOps(blogSnapshot, diffSchemas(blogSnapshot, blogWithItem));
    expect(result).toEqual(blogWithItem);
  });
});
