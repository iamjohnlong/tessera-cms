import { describe, expect, it } from "vitest";
import { categoryEnum, field } from "./__fixtures__/blog";
import { applyOps, SchemaError } from "./applyOps";
import { toApi, toStored } from "./entryData";
import { createMatcher, findInValue, replaceInValue } from "./findReplace";
import { buildSearchText } from "./indexing";
import { withItemIds } from "./localizedData";
import { type RichTextNode, richTextComponents } from "./richText";
import type { ModelDef, SchemaSnapshot } from "./schemaTypes";
import { validateEntryData } from "./validateEntry";

/** Asset and component embeds in rich text (docs/RICH-TEXT.md). */

const callout: ModelDef = {
  id: "mdl_callout",
  apiId: "Callout",
  pluralApiId: "Callouts",
  displayName: "Callout",
  kind: "component",
  fields: [
    field({ id: "fld_c_title", apiId: "title", type: "string", required: true, searchable: true }),
    field({
      id: "fld_c_tone",
      apiId: "tone",
      type: "enum",
      config: { enumerationId: categoryEnum.id },
    }),
  ],
};

const article: ModelDef = {
  id: "mdl_article",
  apiId: "Article",
  pluralApiId: "Articles",
  displayName: "Article",
  kind: "model",
  fields: [
    field({
      id: "fld_body",
      apiId: "body",
      type: "richText",
      searchable: true,
      config: { allowedComponentIds: [callout.id], allowAssetEmbeds: true },
    }),
    field({ id: "fld_plain", apiId: "plain", type: "richText" }),
  ],
};

const snapshot: SchemaSnapshot = { models: [callout, article], enumerations: [categoryEnum] };

const doc = (...content: RichTextNode[]): RichTextNode => ({ type: "doc", content });
const calloutEmbed = (data: Record<string, unknown>, id: string | null = null): RichTextNode => ({
  type: "componentEmbed",
  attrs: { id, component: "Callout", data },
});

describe("validation", () => {
  it("accepts allowed embeds and rejects embeds the field doesn't allow", () => {
    const body = doc(
      { type: "assetEmbed", attrs: { assetId: "a1" } },
      calloutEmbed({ title: "Hi" }),
    );
    expect(validateEntryData(article, snapshot, { body }, { mode: "publish" })).toEqual({
      ok: true,
    });
    const result = validateEntryData(article, snapshot, { plain: body }, { mode: "draft" });
    expect(!result.ok && result.errors).toEqual([
      { path: "plain", code: "type", message: "plain can't embed assets" },
    ]);
  });

  it("validates embedded component data like a component field's items", () => {
    const body = doc(
      calloutEmbed({ title: "" }, "cmp_a"),
      { type: "paragraph", content: [{ type: "text", text: "x" }] },
      calloutEmbed({ tone: "nope" }, "cmp_a"),
      { type: "componentEmbed", attrs: { component: "Article", data: {} } },
    );
    const draft = validateEntryData(article, snapshot, { body }, { mode: "draft" });
    expect(!draft.ok && draft.errors.map((error) => [error.path, error.code])).toEqual([
      ["body.components[1]", "duplicateId"],
      ["body.components[1].tone", "enumValue"],
      ["body.components[2]", "componentType"],
    ]);
    const publish = validateEntryData(article, snapshot, { body }, { mode: "publish" });
    expect(!publish.ok && publish.errors.map((error) => error.path)).toContain(
      "body.components[0].title",
    );
  });
});

describe("storage", () => {
  it("stores embedded items by component id and field id, and reads them back by apiId", () => {
    const body = doc(calloutEmbed({ title: "Hi", tone: "news" }, "cmp_a"));
    const stored = toStored(article, snapshot, { body });
    expect(richTextComponents(stored.fld_body as RichTextNode)).toEqual([
      { id: "cmp_a", component: callout.id, data: { fld_c_title: "Hi", fld_c_tone: "val_news" } },
    ]);
    expect(toApi(article, snapshot, stored)).toEqual({ body });
  });

  it("gives embedded items ids, keeping existing ones", () => {
    const stored = toStored(article, snapshot, {
      body: doc(calloutEmbed({ title: "A" }), calloutEmbed({ title: "B" }, "cmp_keep")),
    });
    let next = 0;
    const withIds = withItemIds(article, snapshot, stored, () => `cmp_${++next}`);
    expect(richTextComponents(withIds.fld_body as RichTextNode).map((item) => item.id)).toEqual([
      "cmp_1",
      "cmp_keep",
    ]);
  });

  it("puts embedded components' searchable text in the search text", () => {
    const stored = toStored(article, snapshot, {
      body: doc(
        { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
        calloutEmbed({ title: "Careful" }),
      ),
    });
    expect(buildSearchText(article, snapshot, stored)).toBe("Intro\nCareful");
  });

  it("finds and replaces text inside embedded components", () => {
    const stored = toStored(article, snapshot, {
      body: doc(
        { type: "paragraph", content: [{ type: "text", text: "old intro" }] },
        calloutEmbed({ title: "old callout" }, "cmp_a"),
      ),
    });
    const body = article.fields[0];
    if (!body) throw new Error("no body");
    const matcher = createMatcher({ find: "old", replace: "new", regex: false, flags: "" });
    const found = findInValue(body, stored.fld_body, matcher, { snapshot });
    expect(found.map((match) => match.path)).toEqual(["body", "body.components[0].title"]);
    const { value } = replaceInValue(body, stored.fld_body, matcher, found, snapshot);
    expect(toApi(article, snapshot, { fld_body: value })).toEqual({
      body: doc(
        { type: "paragraph", content: [{ type: "text", text: "new intro" }] },
        calloutEmbed({ title: "new callout" }, "cmp_a"),
      ),
    });
  });
});

describe("schema", () => {
  const issues = (models: ModelDef[]) => {
    try {
      applyOps({ models: [], enumerations: [categoryEnum] }, [
        ...models.map((model) => ({ op: "createModel" as const, model })),
      ]);
      return [];
    } catch (error) {
      if (error instanceof SchemaError) return error.issues.map((issue) => issue.message);
      throw error;
    }
  };

  it("checks the embedded components and the asset settings", () => {
    expect(issues([callout, article])).toEqual([]);
    const withModel: ModelDef = {
      ...article,
      fields: [
        field({
          id: "fld_body",
          apiId: "body",
          type: "richText",
          config: { allowedComponentIds: [article.id], allowedMimeTypes: ["image/*"] },
        }),
        field({
          id: "fld_title",
          apiId: "title",
          type: "string",
          config: { allowAssetEmbeds: true },
        }),
      ],
    };
    expect(issues([withModel])).toEqual([
      `Rich text can't embed "Article" as a component: it's a model`,
      "Only asset fields and rich text fields embedding assets have allowed file types",
      "Only rich text fields can embed assets",
    ]);
  });

  it("rejects a component that embeds itself in rich text", () => {
    const selfish: ModelDef = {
      ...callout,
      fields: [
        field({
          id: "fld_c_body",
          apiId: "body",
          type: "richText",
          config: { allowedComponentIds: [callout.id] },
        }),
      ],
    };
    expect(issues([selfish])).toEqual(['Component "Callout" contains itself (Callout → Callout)']);
  });
});
