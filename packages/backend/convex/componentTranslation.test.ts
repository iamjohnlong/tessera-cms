import { mockModel } from "@convex-dev/agent";
import { type ApiData, EMPTY_BRAND_KIT, type ModelDef } from "@tessera-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { changeSchema, field, newBackend, type SessionClient, setupProject } from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { buildSearchDocument, defaultSearchFieldIds } from "./lib/searchMapping";
import { indexDocsOf, isSearchableModel } from "./lib/semantic";
import { loadSnapshot } from "./lib/snapshot";

/**
 * Translating inside components (docs/LOCALIZATION.md, "Components"): AI translation, the
 * Translator agent, find & replace, search text and translation status, on a shared block list
 * (localized inner headings) and a localized block list (each locale's own blocks).
 */

let model = mockModel({ content: [{ type: "text", text: "unused" }] });
vi.mock("./lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/ai")>()),
  aiModel: () => model,
}));

/** The model answers every call with these translations. */
const answer = (translations: { id: string; text: string }[]) => {
  model = mockModel({ content: [{ type: "text", text: JSON.stringify({ translations }) }] });
};
/** What the mocked model was asked; its declared type doesn't say it records that. */
const prompt = () => JSON.stringify("doGenerateCalls" in model ? model.doGenerateCalls : null);

const hero: ModelDef = {
  id: "mdl_hero",
  apiId: "Hero",
  pluralApiId: "Heroes",
  displayName: "Hero",
  kind: "component",
  fields: [
    field({
      id: "fld_h_heading",
      apiId: "heading",
      displayName: "Heading",
      type: "string",
      localized: true,
      searchable: true,
    }),
    field({ id: "fld_h_note", apiId: "note", displayName: "Note", type: "string" }),
  ],
};
/** Only blocks hold localized content: the title is shared. */
const page: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  fields: [
    field({ id: "fld_p_title", apiId: "title", displayName: "Title", type: "string" }),
    field({
      id: "fld_p_blocks",
      apiId: "blocks",
      displayName: "Blocks",
      type: "component",
      list: true,
      config: { allowedComponentIds: ["mdl_hero"] },
    }),
    field({
      id: "fld_p_local",
      apiId: "local",
      displayName: "Local blocks",
      type: "component",
      list: true,
      localized: true,
      config: { allowedComponentIds: ["mdl_hero"] },
    }),
  ],
};

interface Item {
  id: string;
  component: string;
  data: Record<string, unknown>;
}
/** A list value (component items), or none. */
const list = (value: unknown): Item[] => (Array.isArray(value) ? value : []);
const items = (data: ApiData | undefined, apiId: string): Item[] => list(data?.[apiId]);

beforeEach(() => {
  vi.useFakeTimers();
  vi.stubEnv("ANTHROPIC_API_KEY", "test-key");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: hero },
    { op: "createModel", model: page },
  ]);
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  await owner.mutation(api.localization.saveGlossary, {
    environmentId,
    glossary: { terms: [{ term: "Pricing", translations: { de: "Preise" } }], doNotTranslate: [] },
  });
  const entryId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Page",
    data: {
      title: "Home",
      blocks: [
        { component: "Hero", data: { heading: "Welcome", note: "n1" } },
        { component: "Hero", data: { heading: "Pricing", note: "n2" } },
      ],
      local: [{ component: "Hero", data: { heading: "Only here", note: "Small print" } }],
    },
  });
  const read = async (locale: string) =>
    (await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale }))?.data;
  const english = await read("en");
  const [first, second] = items(english, "blocks").map((item) => item.id);
  const [local] = items(english, "local").map((item) => item.id);
  if (!first || !second || !local) throw new Error("The blocks have no ids");
  return { t, ...project, entryId, read, ids: { first, second, local } };
}

/** Writes German headings into the shared blocks, keeping their ids and structure. */
async function translateBlocks(
  context: {
    owner: SessionClient;
    entryId: Id<"entries">;
    read: (locale: string) => Promise<ApiData | undefined>;
  },
  headings: (string | null)[],
) {
  const english = await context.read("en");
  await context.owner.mutation(api.entries.update, {
    entryId: context.entryId,
    locale: "de",
    data: {
      blocks: items(english, "blocks").map((item, index) => ({
        ...item,
        data: { ...item.data, heading: headings[index] ?? null },
      })),
    },
  });
}

describe("AI translation inside components", () => {
  it("translates shared blocks' localized fields per item, and a localized block list whole", async () => {
    const { owner, entryId, read, ids } = await setup();
    answer([
      { id: `blocks.${ids.first}.heading`, text: "Willkommen" },
      { id: `blocks.${ids.second}.heading`, text: "Preise" },
      { id: `local.${ids.local}.heading`, text: "Nur hier" },
      { id: `local.${ids.local}.note`, text: "Kleingedrucktes" },
    ]);
    const result = await owner.action(api.translate.fields, {
      entryId,
      sourceLocale: "en",
      targetLocale: "de",
      fieldApiIds: ["blocks", "local"],
    });
    const asked = prompt();
    // The glossary applies to text inside blocks; shared values aren't sent.
    expect(asked).toContain('\\"Pricing\\" → \\"Preise\\"');
    expect(asked).toContain("Blocks › Hero #2 › Heading");
    expect(asked).not.toContain("n1");

    const [blocks, local] = result;
    expect(blocks?.parts).toEqual([
      {
        path: `blocks[id=${ids.first}].heading`,
        labels: ["Blocks", "Hero #1", "Heading"],
        itemId: ids.first,
        field: "heading",
        source: "Welcome",
        suggestion: "Willkommen",
      },
      {
        path: `blocks[id=${ids.second}].heading`,
        labels: ["Blocks", "Hero #2", "Heading"],
        itemId: ids.second,
        field: "heading",
        source: "Pricing",
        suggestion: "Preise",
      },
    ]);
    // German's own value of the shared blocks: the same items, its headings.
    expect(
      list(blocks?.suggestion).map((item) => [item.id, item.data.heading, item.data.note]),
    ).toEqual([
      [ids.first, "Willkommen", "n1"],
      [ids.second, "Preise", "n2"],
    ]);
    // The localized list: English's blocks (ids kept), every text translated.
    expect(
      list(local?.suggestion).map((item) => [item.id, item.data.heading, item.data.note]),
    ).toEqual([[ids.local, "Nur hier", "Kleingedrucktes"]]);

    // Applied as the editor does, German gets its own values; English keeps its own.
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: { blocks: blocks?.suggestion, local: local?.suggestion },
    });
    const german = await read("de");
    expect(items(german, "blocks").map((item) => item.data.heading)).toEqual([
      "Willkommen",
      "Preise",
    ]);
    expect(items(german, "local").map((item) => item.data.note)).toEqual(["Kleingedrucktes"]);
    const english = await read("en");
    expect(items(english, "blocks").map((item) => [item.id, item.data.heading])).toEqual([
      [ids.first, "Welcome"],
      [ids.second, "Pricing"],
    ]);
    expect(items(english, "local").map((item) => item.data.heading)).toEqual(["Only here"]);
  });
});

describe("Translator agent inside components", () => {
  it("suggests values by item id, shown by block, and approving writes German's own values", async () => {
    const context = await setup();
    const { t, owner, environmentId, entryId, read, ids } = context;
    // German has its own first heading already: with "only empty" it's left alone.
    await translateBlocks(context, ["Hallo", null]);
    await owner.mutation(api.contentAgents.save, {
      environmentId,
      preset: "translator",
      settings: {
        enabled: true,
        modelIds: [],
        fields: [],
        targetLocales: ["de"],
        onlyEmpty: true,
        collectInRelease: false,
      },
    });
    answer([
      { id: `blocks.${ids.second}.heading`, text: "Preise" },
      { id: `local.${ids.local}.heading`, text: "Nur hier" },
      { id: `local.${ids.local}.note`, text: "Kleingedrucktes" },
    ]);
    const runId = await owner.mutation(api.agentRuns.start, {
      environmentId,
      preset: "translator",
      target: { kind: "entries", entryIds: [entryId] },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const asked = prompt();
    expect(asked).not.toContain(`blocks.${ids.first}.heading`);

    const { items: pending } = await owner.query(api.agentSuggestions.forRun, {
      runId,
      status: "pending",
    });
    const inner = pending.find((row) => row.fieldApiId === "blocks");
    expect(inner).toMatchObject({
      locale: "de",
      title: "Heading",
      before: null,
      after: "Preise",
      problems: [],
      target: {
        itemId: ids.second,
        fieldId: "fld_h_heading",
        fieldApiId: "heading",
        componentId: "mdl_hero",
        path: `blocks[id=${ids.second}].heading`,
        labels: ["Blocks", "Hero #2", "Heading"],
      },
    });
    const whole = pending.find((row) => row.fieldApiId === "local");
    expect(whole?.target).toBeUndefined();
    expect(list(whole?.after).map((item) => [item.id, item.data.heading])).toEqual([
      [ids.local, "Nur hier"],
    ]);
    expect(pending).toHaveLength(2);

    const result = await owner.mutation(api.agentSuggestions.approve, {
      suggestionIds: pending.map((row) => row._id),
    });
    expect(result).toMatchObject({ approved: 2, failed: [] });
    // The editor gets the fields' new values in German.
    expect(result.written).toHaveLength(1);
    expect(items(result.written[0]?.data, "blocks").map((item) => item.data.heading)).toEqual([
      "Hallo",
      "Preise",
    ]);

    const german = await read("de");
    expect(items(german, "blocks").map((item) => [item.id, item.data.heading])).toEqual([
      [ids.first, "Hallo"],
      [ids.second, "Preise"],
    ]);
    expect(items(german, "local").map((item) => item.data.note)).toEqual(["Kleingedrucktes"]);
    const english = await read("en");
    expect(items(english, "blocks").map((item) => item.data.heading)).toEqual([
      "Welcome",
      "Pricing",
    ]);
    // Headings stay out of the shared structure: German's are its own.
    const neutral = await t.run((ctx) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) =>
          q.eq("entryId", entryId).eq("stage", "DRAFT").eq("locale", "*"),
        )
        .unique(),
    );
    expect(JSON.stringify(neutral?.data)).not.toContain("Preise");
  });

  it("holds back a suggestion whose value changed since, by block", async () => {
    const context = await setup();
    const { t, owner, environmentId, entryId, ids } = context;
    await owner.mutation(api.contentAgents.save, {
      environmentId,
      preset: "translator",
      settings: {
        enabled: true,
        modelIds: [],
        fields: [{ modelId: "mdl_page", fieldId: "fld_p_blocks" }],
        targetLocales: ["de"],
        onlyEmpty: true,
        collectInRelease: false,
      },
    });
    answer([{ id: `blocks.${ids.first}.heading`, text: "Willkommen" }]);
    const runId = await owner.mutation(api.agentRuns.start, {
      environmentId,
      preset: "translator",
      target: { kind: "entries", entryIds: [entryId] },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const { items: pending } = await owner.query(api.agentSuggestions.forRun, {
      runId,
      status: "pending",
    });
    expect(pending).toHaveLength(1);
    await translateBlocks(context, ["Servus", null]);
    const result = await owner.mutation(api.agentSuggestions.approve, {
      suggestionIds: pending.map((row) => row._id),
    });
    expect(result.failed[0]?.message).toBe(
      "Blocks › Hero #1 › Heading changed since the agent read it: run the agent again for a fresh suggestion",
    );
  });
});

describe("find and replace inside components", () => {
  it("finds a German inner value by block and replaces only German's", async () => {
    const context = await setup();
    const { owner, environmentId, entryId, read } = context;
    await translateBlocks(context, ["Willkommen", "Preise"]);
    const scan = (locales: string[], find: string) =>
      owner.query(api.findReplace.scan, {
        environmentId,
        modelApiId: "Page",
        fieldApiIds: ["blocks"],
        locales,
        query: { find, replace: "Hallo", regex: false, flags: "" },
        paginationOpts: { numItems: 25, cursor: null },
        limit: 500,
      });
    const { matches } = await scan(["de"], "Willkommen");
    expect(matches).toHaveLength(1);
    expect(matches[0]).toMatchObject({
      entryId,
      locale: "de",
      field: "blocks",
      path: "blocks[0].heading",
      labels: ["Blocks", "Hero #1", "Heading"],
      text: "Willkommen",
    });
    // English's headings are English's own: found in English, not in the shared structure.
    expect((await scan(["en"], "Welcome")).matches.map((match) => match.locale)).toEqual(["en"]);
    expect((await scan([], "n1")).matches.map((match) => match.locale)).toEqual([null]);

    const [match] = matches;
    if (!match) throw new Error("No match");
    const { results } = await owner.mutation(api.findReplace.apply, {
      environmentId,
      query: { find: "Willkommen", replace: "Hallo", regex: false, flags: "" },
      entries: [
        {
          entryId,
          locale: "de",
          fields: [
            {
              field: "blocks",
              matches: [
                {
                  occurrence: match.occurrence,
                  text: match.text,
                  before: match.before,
                  after: match.after,
                },
              ],
            },
          ],
        },
      ],
    });
    expect(results).toEqual([{ entryId, locale: "de", replaced: 1, skipped: 0 }]);
    expect(items(await read("de"), "blocks").map((item) => item.data.heading)).toEqual([
      "Hallo",
      "Preise",
    ]);
    expect(items(await read("en"), "blocks").map((item) => item.data.heading)).toEqual([
      "Welcome",
      "Pricing",
    ]);
  });
});

describe("search text inside components", () => {
  it("indexes each locale's block text, semantic and external", async () => {
    const context = await setup();
    const { t, owner, entryId } = context;
    await translateBlocks(context, ["Willkommen", null]);
    const { docs, searchable } = await t.run(async (ctx) => {
      const entry = await ctx.db.get(entryId);
      if (!entry) throw new Error("No entry");
      const snapshot = await loadSnapshot(ctx, entry.environmentId);
      return {
        docs: await indexDocsOf(ctx, entry, "test"),
        searchable: isSearchableModel(page, snapshot),
      };
    });
    // The page's only searchable text is inside its blocks.
    expect(searchable).toBe(true);
    const text = (locale: string) =>
      docs.find((doc) => doc.stage === "DRAFT" && doc.locale === locale)?.text ?? "";
    expect(text("en")).toContain("Welcome");
    expect(text("de")).toContain("Willkommen");
    expect(text("de")).not.toContain("Welcome");

    // External search: the synced blocks' text as German reads them (fallbacks applied).
    const snapshot = { models: [hero, page], enumerations: [] };
    const fieldIds = defaultSearchFieldIds(page, snapshot);
    expect(fieldIds).toContain("fld_p_blocks");
    const german = await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale: "de" });
    const document = buildSearchDocument({
      entryId,
      model: page,
      fields: page.fields.filter((candidate) => fieldIds.includes(candidate.id)),
      snapshot,
      stage: "DRAFT",
      locale: "de",
      data: german?.data ?? {},
      updatedAt: 0,
      publishedAt: null,
      url: null,
      termPaths: new Map(),
    });
    expect(document.text).toContain("Willkommen");
    expect(document.text).toContain("Pricing");
    expect(document.text).not.toContain("Welcome");
  });
});

describe("translation status inside components", () => {
  it("counts localized inner values per item", async () => {
    const context = await setup();
    const { owner, environmentId } = context;
    await translateBlocks(context, ["Willkommen", null]);
    expect(await owner.query(api.dashboardWidgets.translationStatus, { environmentId })).toEqual({
      models: [{ apiId: "Page", displayName: "Page" }],
      sampled: 1,
      total: 1,
      locales: [
        {
          code: "de",
          displayName: "German",
          translated: 1,
          outdated: 0,
          missing: 0,
          // English: two headings and its local blocks; German: one heading of its own.
          values: { source: 3, translated: 1 },
        },
      ],
    });
  });
});

describe("AI assist inside components", () => {
  it("writes a block's localized field in the locale, saved as its own value", async () => {
    const context = await setup();
    const { owner, environmentId, read } = context;
    model = mockModel({
      content: [{ type: "text", text: JSON.stringify({ value: "Herzlich willkommen" }) }],
    });
    // The Studio asks for the block's field by its component.
    const value = await owner.action(api.assist.suggest, {
      environmentId,
      modelApiId: "Hero",
      fieldApiId: "heading",
      action: "improve",
      value: "Willkommen",
      context: { Note: "n1" },
      language: "German",
      locale: "de",
    });
    expect(value).toBe("Herzlich willkommen");
    expect(prompt()).toContain('\\"Heading\\" field of a Hero');
    await translateBlocks(context, [value, null]);
    expect(items(await read("de"), "blocks").map((item) => item.data.heading)).toEqual([
      "Herzlich willkommen",
      "Pricing",
    ]);
    expect(items(await read("en"), "blocks").map((item) => item.data.heading)).toEqual([
      "Welcome",
      "Pricing",
    ]);
  });
});

describe("link checker and brand kit inside components", () => {
  /** German's own first heading, and a shared note on the second block (set in English). */
  async function withTexts(heading: string, note: string) {
    const context = await setup();
    const { owner, entryId, read } = context;
    await translateBlocks(context, [heading, null]);
    const english = await read("en");
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: {
        blocks: items(english, "blocks").map((item, index) =>
          index === 1 ? { ...item, data: { ...item.data, note } } : item,
        ),
      },
    });
    const run = async (preset: "linkChecker" | "contentHealth") => {
      await owner.mutation(api.contentAgents.save, {
        environmentId: context.environmentId,
        preset,
        settings: {
          enabled: true,
          modelIds: [],
          fields: [],
          targetLocales: [],
          onlyEmpty: true,
          collectInRelease: false,
        },
      });
      const runId = await owner.mutation(api.agentRuns.start, {
        environmentId: context.environmentId,
        preset,
        target: { kind: "entries", entryIds: [entryId] },
      });
      await context.t.finishAllScheduledFunctions(vi.runAllTimers);
      return (await owner.query(api.agentSuggestions.forRun, { runId, status: "pending" })).items;
    };
    return { ...context, run };
  }

  it("checks each locale's own links inside blocks, by block", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: URL | string) => {
        const url = String(input);
        if (url.startsWith("https://moved.example")) {
          return new Response(null, { status: 301, headers: { Location: "https://new.example/" } });
        }
        if (url.startsWith("https://gone.example")) return new Response(null, { status: 404 });
        return new Response(null, { status: 200 });
      }),
    );
    const { run } = await withTexts("Mehr: https://moved.example/alt", "https://gone.example/x");
    const found = await run("linkChecker");
    expect(
      found.map((row) => [row.locale, row.title, row.target?.labels.join(" › "), row.after]),
    ).toEqual([
      // German's own heading, with a fix; English's heading has no link.
      ["de", "Link redirects", "Blocks › Hero #1 › Heading", "Mehr: https://new.example/"],
      // The shared note: once, in the default locale.
      ["en", "Broken link (404)", "Blocks › Hero #2 › Note", undefined],
    ]);
    expect(found[0]?.reasoning).toContain("(Blocks › Hero #1 › Heading)");
  });

  it("lints each locale's own text inside blocks, and its fix writes that locale's value", async () => {
    const { owner, environmentId, read, run } = await withTexts("Ein cheap Angebot", "cheap note");
    await owner.mutation(api.brandKit.save, {
      environmentId,
      kit: {
        ...EMPTY_BRAND_KIT,
        bannedTerms: [{ term: "cheap", replacement: "affordable" }],
      },
    });
    const found = (await run("contentHealth")).filter((row) => row.title === "Brand kit issue");
    expect(found.map((row) => [row.locale, row.target?.labels.join(" › "), row.after])).toEqual([
      ["de", "Blocks › Hero #1 › Heading", "Ein affordable Angebot"],
      ["en", "Blocks › Hero #2 › Note", "affordable note"],
    ]);
    const german = found.find((row) => row.locale === "de");
    if (!german) throw new Error("No German finding");
    await owner.mutation(api.agentSuggestions.approve, { suggestionIds: [german._id] });
    expect(items(await read("de"), "blocks").map((item) => item.data.heading)).toEqual([
      "Ein affordable Angebot",
      "Pricing",
    ]);
    expect(items(await read("en"), "blocks").map((item) => item.data.heading)).toEqual([
      "Welcome",
      "Pricing",
    ]);
  });
});
