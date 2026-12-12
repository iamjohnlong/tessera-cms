import { type ModelDef, parseRichText, richTextComponents } from "@tessera-cms/core";
import { describe, expect, it } from "vitest";
import { changeSchema, errorCode, field, newBackend, setupProject } from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { segmentsOf, translatedValue } from "./translate";

/** Asset and component embeds in rich text (docs/RICH-TEXT.md), end to end. */

const callout: ModelDef = {
  id: "mdl_callout",
  apiId: "Callout",
  pluralApiId: "Callouts",
  displayName: "Callout",
  kind: "component",
  fields: [
    field({ id: "fld_c_title", apiId: "title", type: "string", required: true, searchable: true }),
    field({ id: "fld_c_image", apiId: "image", type: "asset" }),
  ],
};

const article: ModelDef = {
  id: "mdl_article",
  apiId: "Article",
  pluralApiId: "Articles",
  displayName: "Article",
  kind: "model",
  titleFieldId: "fld_name",
  fields: [
    field({ id: "fld_name", apiId: "name", type: "string" }),
    field({
      id: "fld_body",
      apiId: "body",
      type: "richText",
      searchable: true,
      config: {
        allowedComponentIds: [callout.id],
        allowAssetEmbeds: true,
        allowedMimeTypes: ["image/*"],
      },
    }),
  ],
};

/** A 2 × 1 PNG header: enough for the size reader. */
const PNG = new Uint8Array([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 0, 2,
  0, 0, 0, 1, 8, 6, 0, 0, 0,
]);

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: callout },
    { op: "createModel", model: article },
  ]);
  const upload = async (bytes: Uint8Array<ArrayBuffer>, fileName: string, type: string) => {
    const storageId = await t.run((ctx) => ctx.storage.store(new Blob([bytes], { type })));
    return (await owner.mutation(api.assets.create, { environmentId, storageId, fileName }))
      .assetId;
  };
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Site",
    permissions: ["content:read"],
    stages: ["PUBLISHED"],
  });
  const graphql = async (query: string) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    return await response.json();
  };
  const rest = async (path: string) => {
    const response = await t.fetch(`/rest/v1/${path}`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    return await response.json();
  };
  return { t, ...project, upload, graphql, rest };
}

const body = (imageId: string, calloutData: Record<string, unknown>) => ({
  type: "doc",
  content: [
    { type: "paragraph", content: [{ type: "text", text: "Intro" }] },
    { type: "assetEmbed", attrs: { assetId: imageId, alt: "A pixel", caption: "Tiny" } },
    { type: "componentEmbed", attrs: { component: "Callout", data: calloutData } },
  ],
});

describe("rich text embeds", () => {
  it("stores embeds with item ids, tracks asset usage and serves them in both APIs", async () => {
    const { t, owner, environmentId, upload, graphql, rest } = await setup();
    const image = await upload(PNG, "pixel.png", "image/png");
    const inner = await upload(PNG, "inner.png", "image/png");
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Article",
      data: { name: "First", body: body(image, { title: "Careful", image: inner }) },
    });

    const draft = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });
    const parsed = parseRichText(draft?.data.body);
    const [item] = "document" in parsed ? richTextComponents(parsed.document) : [];
    expect(item).toMatchObject({
      id: expect.stringMatching(/^cmp_/),
      component: "Callout",
      data: { title: "Careful", image: inner },
    });

    // Where used: the embedded asset and the asset inside the embedded component.
    const usage = await t.run((ctx) =>
      ctx.db
        .query("assetUsages")
        .withIndex("by_doc", (q) => q.eq("entryId", entryId).eq("stage", "DRAFT"))
        .collect(),
    );
    expect(usage.map((row) => [row.assetId, row.path])).toEqual(
      expect.arrayContaining([
        [image, ["fld_body"]],
        [inner, ["fld_body", "fld_c_image"]],
      ]),
    );
    // Search text includes the component's text.
    const neutral = await t.run((ctx) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", entryId).eq("stage", "DRAFT").eq("locale", "*"),
        )
        .unique(),
    );
    expect(neutral?.searchText).toContain("Careful");

    await owner.mutation(api.entries.publish, { entryId });
    const result = await graphql(`{
      articles {
        body {
          html
          markdown
          assets { id fileName width }
          components { __typename ... on Callout { id title image { id } } }
        }
      }
    }`);
    expect(result.errors).toBeUndefined();
    const [published] = result.data.articles;
    expect(published.body.assets).toEqual([{ id: image, fileName: "pixel.png", width: 2 }]);
    expect(published.body.components).toEqual([
      { __typename: "Callout", id: item?.id, title: "Careful", image: { id: inner } },
    ]);
    expect(published.body.html).toContain(`<figure data-asset-id="${image}"><img src="`);
    expect(published.body.html).toContain('alt="A pixel"');
    expect(published.body.html).toContain("<figcaption>Tiny</figcaption>");
    expect(published.body.html).toContain('<div data-component="Callout"');
    expect(published.body.markdown).toMatch(/!\[A pixel\]\(http[^)]+\)\n\n_Tiny_/);

    const list = await rest("articles?populate=1");
    const nodes = list.data[0].fields.body.content;
    expect(nodes[1].attrs.asset).toMatchObject({ id: image, fileName: "pixel.png" });
    expect(nodes[2].attrs.data).toMatchObject({
      title: "Careful",
      image: expect.objectContaining({ id: inner }),
    });
  });

  it("rejects embeds the field doesn't allow and invalid embedded data", async () => {
    const { owner, environmentId, upload } = await setup();
    const pdf = await upload(new Uint8Array([0x25, 0x50, 0x44, 0x46]), "a.pdf", "application/pdf");
    const image = await upload(PNG, "pixel.png", "image/png");
    const create = (data: Record<string, unknown>) =>
      owner.mutation(api.entries.create, { environmentId, modelApiId: "Article", data });

    expect(await errorCode(create({ body: body(pdf, { title: "x" }) }))).toBe("VALIDATION_FAILED");
    expect(
      await errorCode(create({ body: body("kd7missing0000000000000000000000", { title: "x" }) })),
    ).toBe("VALIDATION_FAILED");
    // The embedded component's asset field is checked like the entry's own (no such asset).
    expect(await errorCode(create({ body: body(image, { title: "x", image: "nope" }) }))).toBe(
      "VALIDATION_FAILED",
    );
    // Draft without the required inner title is fine; publishing names the embedded field.
    const entryId: Id<"entries"> = await create({ body: body(image, {}) });
    const failure = await owner
      .mutation(api.entries.publish, { entryId })
      .then(() => null)
      .catch((error: { data?: { details?: { errors?: { path: string }[] } } }) => error.data);
    expect(failure?.details?.errors?.map((error) => error.path)).toContain(
      "body.components[0].title",
    );
  });

  it("applies the field's asset rules to newly embedded assets; publishing checks them all", async () => {
    const { owner, environmentId, upload } = await setup();
    const image = await upload(PNG, "pixel.png", "image/png");
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Article",
      data: { name: "Before rules", body: body(image, { title: "Hi" }) },
    });
    const bodyField = article.fields.find((candidate) => candidate.apiId === "body");
    await changeSchema(owner, environmentId, [
      {
        op: "updateField",
        modelId: article.id,
        fieldId: "fld_body",
        patch: { config: { ...bodyField?.config, assetRules: { minWidth: 100 } } },
      },
    ]);
    // The embed was there before the rule: other edits still save.
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { name: "Renamed" },
    });
    const failure = await owner
      .mutation(api.entries.publish, { entryId })
      .then(() => null)
      .catch((error: { data?: { details?: { errors?: { code: string }[] } } }) => error.data);
    expect(failure?.details?.errors?.map((error) => error.code)).toContain("assetRule");
    // A new embed of a file breaking the rule is refused on save (other bytes: not a duplicate).
    const other = await upload(new Uint8Array([...PNG, 1]), "other.png", "image/png");
    expect(
      await errorCode(
        owner.mutation(api.entries.update, {
          entryId,
          locale: "en",
          data: { body: body(other, { title: "Hi" }) },
        }),
      ),
    ).toBe("VALIDATION_FAILED");
  });
});

describe("translation of rich text embeds", () => {
  it("translates the text fields of embedded components with the text", () => {
    const snapshot = { models: [callout, article], enumerations: [] };
    const value = {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Hello" }] },
        {
          type: "componentEmbed",
          attrs: { id: "cmp_1", component: "Callout", data: { title: "Careful", image: "a1" } },
        },
      ],
    };
    const text = { key: "body", type: "richText" as const, value, snapshot };
    expect(segmentsOf(text)).toEqual([
      { id: "body.0.0", text: "Hello" },
      { id: "body.c0.title", text: "Careful" },
    ]);
    const translated = new Map([
      ["body.0.0", "Hallo"],
      ["body.c0.title", "Vorsicht"],
    ]);
    expect(translatedValue(text, translated)).toEqual({
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Hallo" }] },
        {
          type: "componentEmbed",
          attrs: { id: "cmp_1", component: "Callout", data: { title: "Vorsicht", image: "a1" } },
        },
      ],
    });
    // Without every segment there's no suggestion.
    expect(translatedValue(text, new Map([["body.0.0", "Hallo"]]))).toBeNull();
  });
});
