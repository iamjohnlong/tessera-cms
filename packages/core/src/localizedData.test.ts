import { describe, expect, it } from "vitest";
import { field } from "./__fixtures__/blog";
import { applyOps, isDestructiveOp } from "./applyOps";
import type { StoredData } from "./entryData";
import { buildSearchText } from "./indexing";
import {
  type LocaleLayer,
  localeDocumentValues,
  mergeLocalized,
  mergeLocalizedWithSources,
  normalizeStage,
  pruneOverlays,
  relocalizeStage,
  type StageDocuments,
  searchableLocations,
  splitLocalized,
  withItemIds,
} from "./localizedData";
import { lintSchema } from "./schemaLint";
import type { ModelDef, SchemaSnapshot } from "./schemaTypes";
import { validateEntryData } from "./validateEntry";

// Page.blocks (shared list) → Hero → cta (Cta) → badge (Badge): components three deep, with
// localized and shared inner fields at each level. Page.local is a localized block list.
const badge: ModelDef = {
  id: "mdl_badge",
  apiId: "Badge",
  pluralApiId: "Badges",
  displayName: "Badge",
  kind: "component",
  fields: [
    field({ id: "fld_badge_text", apiId: "text", type: "string", localized: true }),
    field({ id: "fld_badge_color", apiId: "color", type: "color" }),
  ],
};
const cta: ModelDef = {
  id: "mdl_cta",
  apiId: "Cta",
  pluralApiId: "Ctas",
  displayName: "CTA",
  kind: "component",
  fields: [
    field({ id: "fld_cta_label", apiId: "label", type: "string", localized: true }),
    field({ id: "fld_cta_url", apiId: "url", type: "url" }),
    field({
      id: "fld_cta_badge",
      apiId: "badge",
      type: "component",
      config: { allowedComponentIds: ["mdl_badge"] },
    }),
  ],
};
const hero: ModelDef = {
  id: "mdl_hero",
  apiId: "Hero",
  pluralApiId: "Heroes",
  displayName: "Hero",
  kind: "component",
  fields: [
    field({
      id: "fld_hero_heading",
      apiId: "heading",
      type: "string",
      localized: true,
      searchable: true,
    }),
    field({ id: "fld_hero_variant", apiId: "variant", type: "string", searchable: true }),
    field({
      id: "fld_hero_cta",
      apiId: "cta",
      type: "component",
      config: { allowedComponentIds: ["mdl_cta"] },
    }),
  ],
};
const quote: ModelDef = {
  id: "mdl_quote",
  apiId: "Quote",
  pluralApiId: "Quotes",
  displayName: "Quote",
  kind: "component",
  fields: [
    field({ id: "fld_quote_text", apiId: "text", type: "text", localized: true }),
    field({ id: "fld_quote_author", apiId: "author", type: "string" }),
  ],
};
const page: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  fields: [
    field({ id: "fld_page_title", apiId: "title", type: "string", localized: true }),
    field({
      id: "fld_page_blocks",
      apiId: "blocks",
      type: "component",
      list: true,
      config: { allowedComponentIds: ["mdl_hero", "mdl_quote"] },
    }),
    field({
      id: "fld_page_local",
      apiId: "local",
      type: "component",
      list: true,
      localized: true,
      config: { allowedComponentIds: ["mdl_hero", "mdl_quote"] },
    }),
  ],
};
const snapshot: SchemaSnapshot = { models: [badge, cta, hero, quote, page], enumerations: [] };

const B = "fld_page_blocks";
const heroItem = (id: string, data: StoredData) => ({ id, component: "mdl_hero", data });
const quoteItem = (id: string, data: StoredData) => ({ id, component: "mdl_quote", data });

/** The English view: a hero with a CTA and badge (three deep) and a quote. */
const english: StoredData = {
  fld_page_title: "Home",
  [B]: [
    heroItem("cmp_hero", {
      fld_hero_heading: "Welcome",
      fld_hero_variant: "dark",
      fld_hero_cta: {
        id: "cmp_cta",
        component: "mdl_cta",
        data: {
          fld_cta_label: "Start",
          fld_cta_url: "https://example.com",
          fld_cta_badge: {
            id: "cmp_badge",
            component: "mdl_badge",
            data: { fld_badge_text: "New", fld_badge_color: "#ff0000" },
          },
        },
      },
    }),
    quoteItem("cmp_quote", { fld_quote_text: "Hello", fld_quote_author: "Ada" }),
  ],
};

const split = (data: StoredData) => splitLocalized(page, snapshot, data);
const layers = (...entries: [string, StoredData][]): LocaleLayer[] =>
  entries.map(([locale, data]) => ({ locale, data }));

describe("splitLocalized", () => {
  it("keeps the structure in * and puts localized inner values in an overlay by item id", () => {
    const { neutral, localized } = split(english);
    expect(neutral).toEqual({
      [B]: [
        heroItem("cmp_hero", {
          fld_hero_variant: "dark",
          fld_hero_cta: {
            id: "cmp_cta",
            component: "mdl_cta",
            data: {
              fld_cta_url: "https://example.com",
              fld_cta_badge: {
                id: "cmp_badge",
                component: "mdl_badge",
                data: { fld_badge_color: "#ff0000" },
              },
            },
          },
        }),
        quoteItem("cmp_quote", { fld_quote_author: "Ada" }),
      ],
    });
    expect(localized).toEqual({
      fld_page_title: "Home",
      [B]: {
        cmp_hero: { fld_hero_heading: "Welcome" },
        cmp_cta: { fld_cta_label: "Start" },
        cmp_badge: { fld_badge_text: "New" },
        cmp_quote: { fld_quote_text: "Hello" },
      },
    });
  });

  it("leaves null and absent localized values out of the overlay", () => {
    const { localized } = split({
      [B]: [quoteItem("cmp_quote", { fld_quote_text: null, fld_quote_author: "Ada" })],
    });
    expect(localized).toEqual({});
  });

  it("keeps a localized component field's whole value in the locale part", () => {
    const local = [heroItem("cmp_local", { fld_hero_heading: "Hallo", fld_hero_variant: "x" })];
    expect(split({ fld_page_local: local })).toEqual({
      neutral: {},
      localized: { fld_page_local: local },
    });
  });

  it("refuses items without ids", () => {
    expect(() => split({ [B]: [{ component: "mdl_quote", data: {} }] })).toThrow(/no id/);
  });
});

describe("mergeLocalized", () => {
  const en = split(english);
  const de = split({
    fld_page_title: "Startseite",
    [B]: [
      heroItem("cmp_hero", {
        fld_hero_heading: "Willkommen",
        fld_hero_cta: {
          id: "cmp_cta",
          component: "mdl_cta",
          data: {
            fld_cta_badge: {
              id: "cmp_badge",
              component: "mdl_badge",
              data: { fld_badge_text: "Neu" },
            },
          },
        },
      }),
    ],
  }).localized;
  const deCH = { [B]: { cmp_hero: { fld_hero_heading: "Grüezi" } } };

  it("reads each locale's own values and falls back per field along the chain", () => {
    const merged = mergeLocalized(
      page,
      snapshot,
      en.neutral,
      layers(["de-CH", deCH], ["de", de], ["en", en.localized]),
    );
    expect(merged).toEqual({
      fld_page_title: "Startseite",
      [B]: [
        heroItem("cmp_hero", {
          fld_hero_heading: "Grüezi",
          fld_hero_variant: "dark",
          fld_hero_cta: {
            id: "cmp_cta",
            component: "mdl_cta",
            data: {
              fld_cta_label: "Start",
              fld_cta_url: "https://example.com",
              fld_cta_badge: {
                id: "cmp_badge",
                component: "mdl_badge",
                data: { fld_badge_text: "Neu", fld_badge_color: "#ff0000" },
              },
            },
          },
        }),
        quoteItem("cmp_quote", { fld_quote_text: "Hello", fld_quote_author: "Ada" }),
      ],
    });
  });

  it("gives back what was split (one layer)", () => {
    expect(mergeLocalized(page, snapshot, en.neutral, layers(["en", en.localized]))).toEqual(
      english,
    );
  });

  it("falls back past a cleared value, and keeps it where no locale has one", () => {
    const chain = (title: unknown) =>
      mergeLocalized(
        page,
        snapshot,
        en.neutral,
        layers(["de", { fld_page_title: title }], ["en", en.localized]),
      ).fld_page_title;
    expect(chain(null)).toBe(english.fld_page_title);
    expect(chain("")).toBe(english.fld_page_title);
    expect(
      mergeLocalized(page, snapshot, en.neutral, layers(["de", { fld_page_title: null }]))
        .fld_page_title,
    ).toBeNull();
  });

  it("reports the values inherited from fallback locales", () => {
    const { inherited } = mergeLocalizedWithSources(
      page,
      snapshot,
      en.neutral,
      layers(["de-CH", deCH], ["de", de], ["en", en.localized]),
    );
    expect(inherited).toEqual([
      { path: "title", locale: "de" },
      { path: "blocks[0].cta.label", locale: "en" },
      { path: "blocks[0].cta.badge.text", locale: "de" },
      { path: "blocks[1].text", locale: "en" },
    ]);
  });

  it("treats a null override as none, so the next locale's value shows", () => {
    const cleared = { [B]: { cmp_quote: { fld_quote_text: null } } };
    const merged = mergeLocalized(
      page,
      snapshot,
      en.neutral,
      layers(["de", cleared], ["en", en.localized]),
    );
    expect((merged[B] as { data: StoredData }[])[1]?.data.fld_quote_text).toBe("Hello");
  });

  it("follows the structure's order: reordered items keep their values by id", () => {
    const reordered = { ...en.neutral, [B]: [...(en.neutral[B] as unknown[])].reverse() };
    const merged = mergeLocalized(page, snapshot, reordered, layers(["de", de]));
    expect(merged[B]).toMatchObject([
      { id: "cmp_quote", data: { fld_quote_author: "Ada" } },
      { id: "cmp_hero", data: { fld_hero_heading: "Willkommen" } },
    ]);
    // de has no value of its own for the quote's text (no fallback in this chain).
    expect((merged[B] as { data: StoredData }[])[0]?.data).not.toHaveProperty("fld_quote_text");
  });

  it("reads a localized component field from the first locale that has it, whole", () => {
    const local = [heroItem("cmp_l", { fld_hero_heading: "Hi", fld_hero_variant: "v" })];
    const merged = mergeLocalized(
      page,
      snapshot,
      {},
      layers(["de", {}], ["en", { fld_page_local: local }]),
    );
    expect(merged.fld_page_local).toEqual(local);
  });

  it("still reads localized inner values left in the structure, after every locale", () => {
    const legacy = { [B]: [quoteItem("cmp_quote", { fld_quote_text: "Old" })] };
    expect(mergeLocalized(page, snapshot, legacy, layers(["de", {}]))[B]).toEqual(legacy[B]);
    const own = { [B]: { cmp_quote: { fld_quote_text: "Neu" } } };
    expect(mergeLocalized(page, snapshot, legacy, layers(["de", own]))[B]).toEqual([
      quoteItem("cmp_quote", { fld_quote_text: "Neu" }),
    ]);
  });
});

describe("localeDocumentValues", () => {
  it("is the locale document's own values in entry shape", () => {
    const en = split(english);
    expect(localeDocumentValues(page, snapshot, en.neutral, en.localized)).toEqual({
      fld_page_title: "Home",
      [B]: [
        heroItem("cmp_hero", {
          fld_hero_heading: "Welcome",
          fld_hero_cta: {
            id: "cmp_cta",
            component: "mdl_cta",
            data: {
              fld_cta_label: "Start",
              fld_cta_badge: {
                id: "cmp_badge",
                component: "mdl_badge",
                data: { fld_badge_text: "New" },
              },
            },
          },
        }),
        quoteItem("cmp_quote", { fld_quote_text: "Hello" }),
      ],
    });
  });
});

describe("pruneOverlays", () => {
  const en = split(english);

  it("drops the values of items no longer in the structure, nested ones included", () => {
    const withoutHero = { [B]: [(en.neutral[B] as unknown[])[1]] };
    expect(pruneOverlays(page, snapshot, withoutHero, en.localized)).toEqual({
      fld_page_title: "Home",
      [B]: { cmp_quote: { fld_quote_text: "Hello" } },
    });
  });

  it("drops the overlay when no item is left, and returns null when nothing changes", () => {
    expect(pruneOverlays(page, snapshot, { [B]: [] }, en.localized)).toEqual({
      fld_page_title: "Home",
    });
    expect(pruneOverlays(page, snapshot, en.neutral, en.localized)).toBeNull();
  });
});

describe("withItemIds", () => {
  it("gives items without ids new ones at any depth and keeps the others", () => {
    let next = 0;
    const result = withItemIds(
      page,
      snapshot,
      {
        [B]: [
          {
            component: "mdl_hero",
            data: { fld_hero_cta: { component: "mdl_cta", data: {} } },
          },
          quoteItem("cmp_kept", {}),
        ],
        fld_page_local: [{ component: "mdl_quote", data: {} }],
      },
      () => `cmp_${++next}`,
    );
    expect(result).toEqual({
      [B]: [
        {
          id: "cmp_1",
          component: "mdl_hero",
          data: { fld_hero_cta: { id: "cmp_2", component: "mdl_cta", data: {} } },
        },
        quoteItem("cmp_kept", {}),
      ],
      fld_page_local: [{ id: "cmp_3", component: "mdl_quote", data: {} }],
    });
  });

  it("generates cmp_ ids by default", () => {
    const result = withItemIds(page, snapshot, { [B]: [{ component: "mdl_quote", data: {} }] });
    expect((result[B] as { id: string }[])[0]?.id).toMatch(/^cmp_[a-z0-9]{12}$/);
  });
});

describe("validateEntryData item ids", () => {
  const blocks = (ids: unknown[]) => ({
    blocks: ids.map((id) => ({ id, component: "Quote", data: {} })),
  });

  it("rejects duplicate and malformed ids", () => {
    expect(validateEntryData(page, snapshot, blocks(["a", "a"]), { mode: "draft" })).toEqual({
      ok: false,
      errors: [{ path: "blocks[1]", code: "duplicateId", message: expect.any(String) }],
    });
    const malformed = validateEntryData(page, snapshot, blocks(["_x"]), { mode: "draft" });
    expect(malformed).toMatchObject({ ok: false, errors: [{ path: "blocks[0]", code: "type" }] });
    expect(validateEntryData(page, snapshot, blocks(["a", "b"]), { mode: "draft" })).toEqual({
      ok: true,
    });
  });

  it("checks ids across nested items", () => {
    const data = {
      blocks: [
        {
          id: "x",
          component: "Hero",
          data: { cta: { id: "x", component: "Cta", data: {} } },
        },
      ],
    };
    expect(validateEntryData(page, snapshot, data, { mode: "draft" })).toMatchObject({
      ok: false,
      errors: [{ path: "blocks[0].cta", code: "duplicateId" }],
    });
  });
});

describe("search text", () => {
  it("reads searchable fields inside components; each document holds its own text", () => {
    const en = split(english);
    expect(buildSearchText(page, snapshot, en.neutral)).toBe("dark");
    expect(
      buildSearchText(
        page,
        snapshot,
        localeDocumentValues(page, snapshot, en.neutral, en.localized),
      ),
    ).toBe("Welcome");
  });

  it("knows which documents hold searchable text", () => {
    expect(searchableLocations(page, snapshot)).toEqual({ neutral: true, localized: true });
    const plain = { ...page, fields: [page.fields[0]].flatMap((f) => (f ? [f] : [])) };
    expect(searchableLocations(plain, snapshot)).toEqual({ neutral: false, localized: false });
  });
});

/** The documents of a stage, from each locale's full view. */
function stageOf(views: Record<string, StoredData>, defaultLocale = "en"): StageDocuments {
  const locales: Record<string, StoredData> = {};
  for (const [locale, view] of Object.entries(views)) locales[locale] = split(view).localized;
  return { neutral: split(views[defaultLocale] ?? {}).neutral, locales };
}

function withField(base: SchemaSnapshot, modelId: string, fieldId: string, localized: boolean) {
  return applyOps(base, [{ op: "updateField", modelId, fieldId, patch: { localized } }]);
}

/** The entry as read along `chain` under schema `s`. */
function read(s: SchemaSnapshot, docs: StageDocuments, chain: string[]) {
  const model = s.models.find((candidate) => candidate.id === "mdl_page");
  if (!model) throw new Error("no Page");
  const chainLayers = chain.flatMap((locale) => {
    const data = docs.locales[locale];
    return data ? [{ locale, data }] : [];
  });
  return mergeLocalized(model, s, docs.neutral, chainLayers);
}

describe("relocalizeStage", () => {
  const german: StoredData = {
    fld_page_title: "Startseite",
    [B]: [
      heroItem("cmp_hero", {
        fld_hero_heading: "Willkommen",
        fld_hero_variant: "dark",
        fld_hero_cta: {
          id: "cmp_cta",
          component: "mdl_cta",
          data: {
            fld_cta_url: "https://example.com",
            fld_cta_badge: {
              id: "cmp_badge",
              component: "mdl_badge",
              data: { fld_badge_color: "#ff0000" },
            },
          },
        },
      }),
      quoteItem("cmp_quote", { fld_quote_text: "Hallo", fld_quote_author: "Ada" }),
    ],
  };
  const docs = stageOf({ en: english, de: german });
  const chains = { en: ["en"], de: ["de", "en"] };

  it("inner field turned localized: the shared value moves to the default locale", () => {
    const after = withField(snapshot, "mdl_hero", "fld_hero_variant", true);
    const result = relocalizeStage({
      modelId: "mdl_page",
      before: snapshot,
      after,
      toggle: { modelId: "mdl_hero", fieldId: "fld_hero_variant", toLocalized: true },
      docs,
      defaultLocale: "en",
      chains,
    });
    expect(result.locales.en?.[B]).toMatchObject({ cmp_hero: { fld_hero_variant: "dark" } });
    expect(result.locales.de?.[B]).not.toMatchObject({ cmp_hero: { fld_hero_variant: "dark" } });
    expect((result.neutral[B] as { data: StoredData }[])[0]?.data).not.toHaveProperty(
      "fld_hero_variant",
    );
    // Visible content doesn't change: de falls back to en.
    expect(read(after, result, ["de", "en"])).toEqual(read(snapshot, docs, ["de", "en"]));
  });

  it("inner field turned shared: the default locale's value wins, other values go", () => {
    const after = withField(snapshot, "mdl_quote", "fld_quote_text", false);
    const result = relocalizeStage({
      modelId: "mdl_page",
      before: snapshot,
      after,
      toggle: { modelId: "mdl_quote", fieldId: "fld_quote_text", toLocalized: false },
      docs,
      defaultLocale: "en",
      chains,
    });
    expect((result.neutral[B] as { data: StoredData }[])[1]?.data).toEqual({
      fld_quote_text: "Hello",
      fld_quote_author: "Ada",
    });
    expect(result.locales.de?.[B]).toEqual({ cmp_hero: { fld_hero_heading: "Willkommen" } });
    expect(read(after, result, ["de"])[B]).toMatchObject([
      { data: { fld_hero_heading: "Willkommen" } },
      { data: { fld_quote_text: "Hello" } },
    ]);
  });

  it("nested component field turned localized: each locale gets a full, filled copy", () => {
    const after = withField(snapshot, "mdl_hero", "fld_hero_cta", true);
    const result = relocalizeStage({
      modelId: "mdl_page",
      before: snapshot,
      after,
      toggle: { modelId: "mdl_hero", fieldId: "fld_hero_cta", toLocalized: true },
      docs,
      defaultLocale: "en",
      chains,
    });
    const deOverlay = result.locales.de?.[B] as Record<string, StoredData>;
    const copy = deOverlay.cmp_hero?.fld_hero_cta;
    // de had no label of its own: its copy is filled from en, ids kept.
    expect(copy).toEqual({
      id: "cmp_cta",
      component: "mdl_cta",
      data: {
        fld_cta_label: "Start",
        fld_cta_url: "https://example.com",
        fld_cta_badge: {
          id: "cmp_badge",
          component: "mdl_badge",
          data: { fld_badge_text: "New", fld_badge_color: "#ff0000" },
        },
      },
    });
    expect(result.locales.de?.[B]).not.toHaveProperty("cmp_cta");
    expect((result.neutral[B] as { data: StoredData }[])[0]?.data).not.toHaveProperty(
      "fld_hero_cta",
    );
    for (const chain of [["en"], ["de", "en"]]) {
      expect(read(after, result, chain)).toEqual(read(snapshot, docs, chain));
    }
  });

  it("top-level component field turned localized, then shared again", () => {
    const localized = withField(snapshot, "mdl_page", B, true);
    const toLocal = relocalizeStage({
      modelId: "mdl_page",
      before: snapshot,
      after: localized,
      toggle: { modelId: "mdl_page", fieldId: B, toLocalized: true },
      docs,
      defaultLocale: "en",
      chains,
    });
    expect(toLocal.neutral).toEqual({});
    expect(read(localized, toLocal, ["de", "en"])).toEqual(read(snapshot, docs, ["de", "en"]));

    // de edits its own copy: drops the quote, adds an item of its own, retitles the hero.
    const deBlocks = toLocal.locales.de?.[B] as { id: string; data: StoredData }[];
    const edited: StageDocuments = {
      ...toLocal,
      locales: {
        ...toLocal.locales,
        de: {
          ...toLocal.locales.de,
          [B]: [
            quoteItem("cmp_only_de", { fld_quote_text: "Nur hier" }),
            { ...deBlocks[0], data: { ...deBlocks[0]?.data, fld_hero_heading: "Hallo" } },
          ],
        },
      },
    };
    const back = relocalizeStage({
      modelId: "mdl_page",
      before: localized,
      after: snapshot,
      toggle: { modelId: "mdl_page", fieldId: B, toLocalized: false },
      docs: edited,
      defaultLocale: "en",
      chains,
    });
    // The structure is English; de keeps its values of items with the same id. de's copy had
    // dropped the quote, so it has no text of its own for it and falls back to English.
    expect(read(snapshot, back, ["en"])).toEqual(read(snapshot, docs, ["en"]));
    expect(read(snapshot, back, ["de", "en"])[B]).toMatchObject([
      { id: "cmp_hero", data: { fld_hero_heading: "Hallo", fld_hero_variant: "dark" } },
      { id: "cmp_quote", data: { fld_quote_text: "Hello" } },
    ]);
    // The values de's copy was filled with when it became localized are its own now.
    expect(back.locales.de?.[B]).toEqual({
      cmp_hero: { fld_hero_heading: "Hallo" },
      cmp_cta: { fld_cta_label: "Start" },
      cmp_badge: { fld_badge_text: "New" },
    });
    expect(JSON.stringify(back)).not.toContain("cmp_only_de");
  });

  it("is a destructive op", () => {
    const op = {
      op: "updateField",
      modelId: "mdl_hero",
      fieldId: "fld_hero_variant",
      patch: { localized: true },
    } as const;
    expect(isDestructiveOp(op, snapshot)).toBe(true);
  });
});

describe("normalizeStage", () => {
  it("moves localized inner values left in the structure to the default locale", () => {
    const docs: StageDocuments = {
      neutral: { [B]: [quoteItem("cmp_quote", { fld_quote_text: "Old", fld_quote_author: "A" })] },
      locales: { en: {}, de: {} },
    };
    expect(normalizeStage({ model: page, snapshot, docs, defaultLocale: "en" })).toEqual({
      neutral: { [B]: [quoteItem("cmp_quote", { fld_quote_author: "A" })] },
      locales: { en: { [B]: { cmp_quote: { fld_quote_text: "Old" } } }, de: {} },
    });
  });
});

describe("schema rules", () => {
  it("lets component fields be localized, but not references", () => {
    expect(() => withField(snapshot, "mdl_page", B, true)).not.toThrow();
    expect(() =>
      applyOps(snapshot, [
        {
          op: "addField",
          modelId: "mdl_page",
          field: field({
            id: "fld_page_ref",
            apiId: "related",
            type: "reference",
            localized: true,
            config: { allowedModelIds: ["mdl_page"] },
          }),
        },
      ]),
    ).toThrow();
  });

  it("lints localized inner fields inside localized components, and text-less ones", () => {
    const rules = lintSchema(snapshot).map((finding) => `${finding.rule} ${finding.target}`);
    expect(rules).toContain("localized-inner-ignored Page.local");
    expect(rules).not.toContain("localized-inner-ignored Page.blocks");

    const badgeOnly = applyOps(snapshot, [
      {
        op: "addField",
        modelId: "mdl_page",
        field: field({
          id: "fld_page_badges",
          apiId: "badges",
          type: "component",
          list: true,
          localized: true,
          config: { allowedComponentIds: ["mdl_badge"] },
        }),
      },
    ]);
    const colorOnly = applyOps(badgeOnly, [
      { op: "deleteField", modelId: "mdl_badge", fieldId: "fld_badge_text" },
    ]);
    const findings = lintSchema(colorOnly).filter(
      (finding) => finding.rule === "localized-component-without-text",
    );
    expect(findings.map((finding) => finding.target)).toEqual(["Page.badges"]);
    expect(findings[0]?.fix?.ops).toEqual([
      {
        op: "updateField",
        modelId: "mdl_page",
        fieldId: "fld_page_badges",
        patch: { localized: false },
      },
    ]);
  });
});
