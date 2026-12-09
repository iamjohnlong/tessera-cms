import type { ModelDef } from "@tessera/core";
import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  field,
  newBackend,
  type SessionClient,
  setupProject,
} from "../test/setup";
import { api, internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => vi.useFakeTimers());

const quote: ModelDef = {
  id: "mdl_quote",
  apiId: "Quote",
  pluralApiId: "Quotes",
  displayName: "Quote",
  kind: "component",
  fields: [
    field({ id: "fld_q_text", apiId: "text", type: "text", localized: true, searchable: true }),
    field({ id: "fld_q_author", apiId: "author", type: "string" }),
  ],
};
const page: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  fields: [
    field({ id: "fld_p_title", apiId: "title", type: "string", localized: true }),
    field({
      id: "fld_p_blocks",
      apiId: "blocks",
      type: "component",
      list: true,
      config: { allowedComponentIds: ["mdl_quote"] },
    }),
  ],
};
// A second model holding the same component, nested in its own shared component.
const wrapper: ModelDef = {
  id: "mdl_wrap",
  apiId: "Wrap",
  pluralApiId: "Wraps",
  displayName: "Wrap",
  kind: "component",
  fields: [
    field({
      id: "fld_w_quote",
      apiId: "quote",
      type: "component",
      config: { allowedComponentIds: ["mdl_quote"] },
    }),
  ],
};
const post: ModelDef = {
  id: "mdl_post2",
  apiId: "Article",
  pluralApiId: "Articles",
  displayName: "Article",
  kind: "model",
  fields: [
    field({
      id: "fld_a_wrap",
      apiId: "wrap",
      type: "component",
      config: { allowedComponentIds: ["mdl_wrap"] },
    }),
  ],
};

const block = (id: string, data: Record<string, unknown>) => ({ id, component: "Quote", data });

async function setup(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: quote },
    { op: "createModel", model: page },
    { op: "createModel", model: wrapper },
    { op: "createModel", model: post },
  ]);
  const get = (entryId: Id<"entries">, locale: string, stage = "DRAFT") =>
    owner.query(api.entries.get, { entryId, stage, locale });
  return { ...project, get };
}

async function englishAndGerman(owner: SessionClient, environmentId: Id<"environments">) {
  const entryId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Page",
    data: {
      title: "Home",
      blocks: [
        block("cmp_one", { text: "One", author: "Ada" }),
        block("cmp_two", { text: "Two", author: "Bob" }),
      ],
    },
  });
  await owner.mutation(api.entries.update, {
    entryId,
    locale: "de",
    data: {
      title: "Start",
      blocks: [
        block("cmp_one", { text: "Eins", author: "Ada" }),
        block("cmp_two", { author: "Bob" }),
      ],
    },
  });
  return entryId;
}

describe("localized inner fields of shared components", () => {
  it("keeps per-locale values by item id, with fallback, through reorder and removal", async () => {
    const t = newBackend();
    const { owner, environmentId, get } = await setup(t);
    const entryId = await englishAndGerman(owner, environmentId);

    expect((await get(entryId, "en"))?.data.blocks).toEqual([
      block("cmp_one", { text: "One", author: "Ada" }),
      block("cmp_two", { text: "Two", author: "Bob" }),
    ]);
    // de has its own text for the first block and falls back to en for the second.
    expect((await get(entryId, "de"))?.data.blocks).toEqual([
      block("cmp_one", { text: "Eins", author: "Ada" }),
      block("cmp_two", { text: "Two", author: "Bob" }),
    ]);

    // Reordered in de: en follows, de's value stays with its item.
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: {
        blocks: [
          block("cmp_two", { author: "Bob" }),
          block("cmp_one", { text: "Eins", author: "Ada" }),
        ],
      },
    });
    expect((await get(entryId, "en"))?.data.blocks).toEqual([
      block("cmp_two", { text: "Two", author: "Bob" }),
      block("cmp_one", { text: "One", author: "Ada" }),
    ]);
    expect((await get(entryId, "de"))?.data.blocks).toMatchObject([
      { id: "cmp_two", data: { text: "Two" } },
      { id: "cmp_one", data: { text: "Eins" } },
    ]);

    // Removing a block (from en) prunes its values in every locale.
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: [block("cmp_two", { text: "Two", author: "Bob" })] },
    });
    const docs = await t.run((ctx) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entryId))
        .collect(),
    );
    expect(JSON.stringify(docs.map((doc) => doc.data))).not.toContain("cmp_one");
  });

  it("gives new items ids and rejects duplicates", async () => {
    const t = newBackend();
    const { owner, environmentId, get } = await setup(t);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Page",
      data: { blocks: [{ component: "Quote", data: { author: "Ada" } }] },
    });
    const blocks = (await get(entryId, "en"))?.data.blocks as { id: string }[];
    expect(blocks[0]?.id).toMatch(/^cmp_[a-z0-9]{12}$/);
    const duplicate = owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { blocks: [block("x", {}), block("x", {})] },
    });
    expect(await errorCode(duplicate)).toBe("VALIDATION_FAILED");
  });

  it("publishes per locale, validating and searching each locale's own text", async () => {
    const t = newBackend();
    const { owner, environmentId, get } = await setup(t);
    const entryId = await englishAndGerman(owner, environmentId);
    await owner.mutation(api.entries.publish, { entryId, locales: ["de"] });
    expect((await get(entryId, "de", "PUBLISHED"))?.data.blocks).toMatchObject([
      { data: { text: "Eins" } },
      { data: {} },
    ]);
    await owner.mutation(api.entries.publish, { entryId, locales: ["en"] });
    const search = (locale: string, text: string) =>
      owner.query(api.entries.search, {
        environmentId,
        modelApiId: "Page",
        stage: "PUBLISHED",
        locale,
        text,
      });
    expect((await search("de", "Eins")).map((hit) => hit.id)).toEqual([entryId]);
    expect(await search("en", "Eins")).toEqual([]);
    expect((await search("en", "One")).map((hit) => hit.id)).toEqual([entryId]);
  });

  it("refuses a locale document over the size limit, overlays included", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const entryId = await englishAndGerman(owner, environmentId);
    const big = "x".repeat(200_000);
    const tooLarge = owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: {
        blocks: [1, 2, 3, 4, 5].map((n) => block(`cmp_big${n}`, { text: big })),
      },
    });
    expect(await errorCode(tooLarge)).toBe("DOCUMENT_TOO_LARGE");
  });
});

describe("localization schema changes", () => {
  const toggle = async (
    owner: SessionClient,
    environmentId: Id<"environments">,
    t: Backend,
    modelId: string,
    fieldId: string,
    localized: boolean,
  ) => {
    await changeSchema(
      owner,
      environmentId,
      [{ op: "updateField", modelId, fieldId, patch: { localized } }],
      true,
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);
  };

  it("moves inner values both ways in every model using the component", async () => {
    const t = newBackend();
    const { owner, environmentId, get } = await setup(t);
    const pageId = await englishAndGerman(owner, environmentId);
    const articleId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Article",
      data: {
        wrap: {
          id: "cmp_w",
          component: "Wrap",
          data: { quote: block("cmp_q", { text: "Nested", author: "Cy" }) },
        },
      },
    });

    // Inner text turned shared: the default locale's value wins, de's override goes.
    await toggle(owner, environmentId, t, "mdl_quote", "fld_q_text", false);
    expect((await get(pageId, "de"))?.data.blocks).toMatchObject([
      { data: { text: "One" } },
      { data: { text: "Two" } },
    ]);
    expect((await get(articleId, "en"))?.data.wrap).toMatchObject({
      data: { quote: { id: "cmp_q", data: { text: "Nested", author: "Cy" } } },
    });

    // Back to localized: the shared value moves to en, de falls back to it.
    await toggle(owner, environmentId, t, "mdl_quote", "fld_q_text", true);
    expect((await get(pageId, "de"))?.data.blocks).toMatchObject([
      { data: { text: "One" } },
      { data: { text: "Two" } },
    ]);
    const neutral = await t.run((ctx) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", articleId).eq("stage", "DRAFT").eq("locale", "*"),
        )
        .unique(),
    );
    expect(JSON.stringify(neutral?.data)).not.toContain("Nested");
    expect((await get(articleId, "de"))?.data.wrap).toMatchObject({
      data: { quote: { data: { text: "Nested" } } },
    });
  });

  it("copies a component field per locale and back, keeping visible content", async () => {
    const t = newBackend();
    const { owner, environmentId, get } = await setup(t);
    const pageId = await englishAndGerman(owner, environmentId);
    const before = { en: await get(pageId, "en"), de: await get(pageId, "de") };

    await toggle(owner, environmentId, t, "mdl_page", "fld_p_blocks", true);
    expect((await get(pageId, "en"))?.data).toEqual(before.en?.data);
    expect((await get(pageId, "de"))?.data).toEqual(before.de?.data);

    // de changes its own copy, then the field is shared again: en's items are the structure,
    // de keeps its text for items with the same id.
    await owner.mutation(api.entries.update, {
      entryId: pageId,
      locale: "de",
      data: {
        blocks: [
          block("cmp_two", { text: "Zwei", author: "Bob" }),
          block("cmp_de", { text: "Nur" }),
        ],
      },
    });
    await toggle(owner, environmentId, t, "mdl_page", "fld_p_blocks", false);
    expect((await get(pageId, "en"))?.data).toEqual(before.en?.data);
    expect((await get(pageId, "de"))?.data.blocks).toMatchObject([
      { id: "cmp_one", data: { text: "One" } },
      { id: "cmp_two", data: { text: "Zwei" } },
    ]);
  });
});

describe("item id backfill", () => {
  it("gives stored items ids in documents and versions, and is idempotent", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const entryId = await englishAndGerman(owner, environmentId);
    await owner.mutation(api.entries.publish, { entryId });
    // Data as stored before items had ids.
    const strip = (value: unknown): unknown =>
      Array.isArray(value)
        ? value.map(strip)
        : value && typeof value === "object"
          ? Object.fromEntries(
              Object.entries(value)
                .filter(([key]) => key !== "id")
                .map(([key, inner]) => [key, strip(inner)]),
            )
          : value;
    await t.run(async (ctx) => {
      const docs = await ctx.db.query("entryDocuments").collect();
      for (const doc of docs.filter((row) => row.locale === "*")) {
        await ctx.db.patch(doc._id, { data: strip(doc.data) as Record<string, unknown> });
      }
      for (const row of await ctx.db.query("entryVersions").collect()) {
        if (row.locale === "*")
          await ctx.db.patch(row._id, { data: strip(row.data) as Record<string, unknown> });
      }
    });
    await t.mutation(internal.itemIds.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const ids = await t.run(async (ctx) => {
      const rows = [
        ...(await ctx.db.query("entryDocuments").collect()),
        ...(await ctx.db.query("entryVersions").collect()),
      ].filter((row) => row.locale === "*");
      return rows.map((row) => (row.data.fld_p_blocks as { id?: string }[]).map((item) => item.id));
    });
    for (const list of ids) for (const id of list) expect(id).toMatch(/^cmp_/);
    const again = await t.run((ctx) => ctx.db.query("entryDocuments").collect());
    await t.mutation(internal.itemIds.start, {});
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.query("entryDocuments").collect())).toEqual(again);
  });
});

/** GraphQL (with variables) and REST requests as a token of the environment. */
async function apiClient(
  t: Backend,
  owner: SessionClient,
  environmentId: Id<"environments">,
  permissions: string[],
) {
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Site",
    permissions,
    stages: ["DRAFT", "PUBLISHED"],
  });
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  return {
    graphql: async (query: string, variables: Record<string, unknown> = {}) => {
      const response = await t.fetch("/graphql", {
        method: "POST",
        headers,
        body: JSON.stringify({ query, variables }),
      });
      return await response.json();
    },
    rest: async (path: string) => await (await t.fetch(`/rest/v1/${path}`, { headers })).json(),
  };
}

describe("content API", () => {
  it("returns item ids and each locale's merged inner values (GraphQL and REST)", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    await englishAndGerman(owner, environmentId);
    const reader = await apiClient(t, owner, environmentId, ["content:read"]);
    const query = `query($locales: [Locale!]) {
      pages(stage: DRAFT, locales: $locales) { title blocks { ... on Quote { id text author } } }
    }`;
    expect(await reader.graphql(query, { locales: ["de", "en"] })).toEqual({
      data: {
        pages: [
          {
            title: "Start",
            blocks: [
              { id: "cmp_one", text: "Eins", author: "Ada" },
              // No German text of its own: English, the fallback.
              { id: "cmp_two", text: "Two", author: "Bob" },
            ],
          },
        ],
      },
    });
    expect((await reader.graphql(query, { locales: ["en"] })).data.pages[0].blocks).toEqual([
      { id: "cmp_one", text: "One", author: "Ada" },
      { id: "cmp_two", text: "Two", author: "Bob" },
    ]);
    const rest = await reader.rest("pages?stage=DRAFT&locale=de,en");
    expect(rest.data[0].fields.blocks).toEqual([
      block("cmp_one", { text: "Eins", author: "Ada" }),
      block("cmp_two", { text: "Two", author: "Bob" }),
    ]);
  });

  it("keeps ids sent with items, gives the others ids, and rejects duplicates", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const writer = await apiClient(t, owner, environmentId, [
      "content:read",
      "content:create",
      "content:update",
    ]);
    const create = `mutation($data: PageInput!) {
      createPage(data: $data) { id blocks { ... on Quote { id author } } }
    }`;
    const created = await writer.graphql(create, {
      data: {
        title: "Home",
        blocks: [
          block("cmp_kept", { author: "Ada" }),
          { component: "Quote", data: { author: "Bob" } },
        ],
      },
    });
    const blocks = created.data.createPage.blocks;
    expect(blocks[0]).toEqual({ id: "cmp_kept", author: "Ada" });
    expect(blocks[1].id).toMatch(/^cmp_[a-z0-9]{12}$/);

    const duplicate = await writer.graphql(create, {
      data: { blocks: [block("cmp_x", {}), block("cmp_x", {})] },
    });
    expect(JSON.stringify(duplicate.errors)).toContain("duplicateId");
  });

  it("filters on a localized inner field per locale, with fallback", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    await englishAndGerman(owner, environmentId);
    const reader = await apiClient(t, owner, environmentId, ["content:read"]);
    const titles = async (locales: string[], text: string) => {
      const result = await reader.graphql(
        `query($locales: [Locale!], $text: String) {
          pages(stage: DRAFT, locales: $locales, where: { blocks_some: { text_contains: $text } }) { title }
        }`,
        { locales, text },
      );
      return result.data?.pages.map((page: { title: string }) => page.title) ?? result.errors;
    };
    expect(await titles(["de", "en"], "Eins")).toEqual(["Start"]);
    expect(await titles(["en"], "Eins")).toEqual([]);
    expect(await titles(["en"], "One")).toEqual(["Home"]);
    // German has no text of its own for the second block: its English fallback matches.
    expect(await titles(["de", "en"], "Two")).toEqual(["Start"]);
    expect(await titles(["de"], "Two")).toEqual([]);
  });
});

describe("trash restore", () => {
  it("lays out inner fields whose localization changed while the entry was in the trash", async () => {
    const t = newBackend();
    const { owner, environmentId, get } = await setup(t);
    const entryId = await englishAndGerman(owner, environmentId);
    await owner.mutation(api.entries.remove, { entryId });
    await changeSchema(
      owner,
      environmentId,
      [
        {
          op: "updateField",
          modelId: "mdl_quote",
          fieldId: "fld_q_text",
          patch: { localized: false },
        },
      ],
      true,
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await owner.mutation(api.trash.restore, { entryId, published: false });
    // The default locale's values became the shared ones; German's override is gone.
    expect((await get(entryId, "de"))?.data.blocks).toEqual([
      block("cmp_one", { text: "One", author: "Ada" }),
      block("cmp_two", { text: "Two", author: "Bob" }),
    ]);
    const docs = await t.run((ctx) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entryId))
        .collect(),
    );
    expect(JSON.stringify(docs.map((doc) => doc.data))).not.toContain("Eins");

    // And back: localized again while trashed, the shared text becomes English's.
    await owner.mutation(api.entries.remove, { entryId });
    await changeSchema(
      owner,
      environmentId,
      [
        {
          op: "updateField",
          modelId: "mdl_quote",
          fieldId: "fld_q_text",
          patch: { localized: true },
        },
      ],
      true,
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    await owner.mutation(api.trash.restore, { entryId, published: false });
    const neutral = await t.run((ctx) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", entryId).eq("stage", "DRAFT").eq("locale", "*"),
        )
        .unique(),
    );
    expect(JSON.stringify(neutral?.data)).not.toContain("One");
    expect((await get(entryId, "de"))?.data.blocks).toMatchObject([
      { data: { text: "One" } },
      { data: { text: "Two" } },
    ]);
  });
});
