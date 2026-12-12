import {
  isComponentValue,
  isSharedComponentField,
  type LocaleLayer,
  localeDocumentValues,
  type ModelDef,
  mergeLocalized,
  type SchemaSnapshot,
  type StoredData,
  splitLocalized,
  toApi,
  toStored,
} from "@tessera-cms/core";
import { type BundleEntry, type DocumentData, NEUTRAL_LOCALE } from "./bundle";

/**
 * Localized content in bundles (format version 4, docs/IMPORT-EXPORT.md). A bundle keeps an
 * entry's documents per stage in API shape: `*` holds the fields that aren't localized and, for
 * a shared component field (one that isn't localized), its structure: every item with its `id`,
 * `component` and non-localized inner fields. A locale's document holds its localized fields
 * and, for a shared component field where the locale has values of its own, the same items (by
 * `id`) holding only the locale's localized inner values. A localized component field is a
 * localized field like any other: the whole value is in each locale's document.
 *
 * These helpers turn bundle documents into each locale's view and back through the core helpers
 * (`@tessera-cms/core` localizedData), never reading stored overlays themselves.
 */

/**
 * An item id made from `seed`: the entry's id and the item's path (`blocks[2].items[0]`), so
 * the same item gets the same id in every stage and locale, and across runs. FNV-1a, twice.
 */
function derivedItemId(seed: string): string {
  let a = 0x811c9dc5;
  let b = 0x9747b28c;
  for (let index = 0; index < seed.length; index++) {
    const code = seed.charCodeAt(index);
    a = Math.imul(a ^ code, 0x01000193);
    b = Math.imul(b ^ code, 0x5bd1e995);
    b ^= b >>> 13;
  }
  const part = (value: number) => (value >>> 0).toString(36).padStart(7, "0");
  // 12 characters, like `newId("cmp")`.
  return `cmp_${`${part(a)}${part(b)}`.slice(0, 12)}`;
}

/** `data` (API shape) with an id on every component item that has none, at any depth. */
function itemIds(
  snapshot: SchemaSnapshot,
  model: ModelDef,
  data: DocumentData,
  seed: string,
  path: string,
): DocumentData {
  let result = data;
  for (const field of model.fields) {
    const value = data[field.apiId];
    if (field.type !== "component" || value === null || value === undefined) continue;
    const at = `${path}${field.apiId}`;
    const withId = (item: unknown, index?: number): unknown => {
      if (!isComponentValue(item)) return item;
      const itemPath = index === undefined ? at : `${at}[${index}]`;
      const component = snapshot.models.find(
        (candidate) => candidate.kind === "component" && candidate.apiId === item.component,
      );
      return {
        ...item,
        id: typeof item.id === "string" ? item.id : derivedItemId(`${seed}/${itemPath}`),
        data: component ? itemIds(snapshot, component, item.data, seed, `${itemPath}.`) : item.data,
      };
    };
    result = {
      ...result,
      [field.apiId]:
        field.list && Array.isArray(value)
          ? value.map((item, index) => withId(item, index))
          : withId(value),
    };
  }
  return result;
}

/**
 * The entry with an id on every component item of its documents that has none (bundles before
 * version 4, and importers that don't set them). Ids come from the entry's id and the item's
 * position, so an item without an id in a locale's document is the one at the same place in
 * `*`, and every run of an import gives the same ids.
 */
export function withBundleItemIds(snapshot: SchemaSnapshot, entry: BundleEntry): BundleEntry {
  const model = snapshot.models.find(
    (candidate) => candidate.apiId === entry.model && candidate.kind !== "component",
  );
  if (!model) return entry;
  const documents: BundleEntry["documents"] = {};
  for (const [stage, locales] of Object.entries(entry.documents)) {
    documents[stage] = Object.fromEntries(
      Object.entries(locales).map(([locale, data]) => [
        locale,
        itemIds(snapshot, model, data, entry.id, ""),
      ]),
    );
  }
  return { ...entry, documents };
}

/**
 * A locale's own view of an entry from one stage's bundle documents (API shape, every item with
 * an id: `withBundleItemIds`), as writing it in that locale needs: `*`'s values, the locale's
 * localized fields, and shared component fields' structure with the locale's inner values.
 * Localized inner values left in `*`'s structure (bundles before version 4, when components
 * couldn't be translated) are `legacyLocale`'s, as when a component's field becomes localized.
 * Keys the model doesn't have are kept, so writing the view reports them.
 */
export function bundleLocaleView(
  snapshot: SchemaSnapshot,
  model: ModelDef,
  documents: Record<string, DocumentData>,
  locale: string,
  legacyLocale: string,
): DocumentData {
  const neutralData = documents[NEUTRAL_LOCALE] ?? {};
  const localeData = documents[locale] ?? {};
  const { neutral, localized: legacy } = splitLocalized(
    model,
    snapshot,
    toStored(model, snapshot, neutralData),
  );
  const layers: LocaleLayer[] = [
    {
      locale,
      data: splitLocalized(model, snapshot, toStored(model, snapshot, localeData)).localized,
    },
  ];
  if (locale === legacyLocale) layers.push({ locale: NEUTRAL_LOCALE, data: legacy });
  const view = toApi(model, snapshot, mergeLocalized(model, snapshot, neutral, layers));
  const known = new Set(model.fields.map((field) => field.apiId));
  for (const data of [neutralData, localeData]) {
    for (const [key, value] of Object.entries(data)) if (!known.has(key)) view[key] = value;
  }
  return view;
}

/**
 * A locale's bundle document (API shape) from its stored document and the stage's `*` one:
 * its localized fields, and the shared component fields it has values of its own in, with the
 * structure's items holding only those values.
 */
export function bundleLocaleDocument(
  snapshot: SchemaSnapshot,
  model: ModelDef,
  neutral: StoredData,
  localeData: StoredData,
): DocumentData {
  const values = localeDocumentValues(model, snapshot, neutral, localeData);
  const own = splitLocalized(model, snapshot, values).localized;
  for (const field of model.fields) {
    if (isSharedComponentField(field) && !(field.id in own)) delete values[field.id];
  }
  return toApi(model, snapshot, values);
}

/**
 * One stage's bundle documents from each locale's own view of an entry (API shape, as a reader
 * of the locale sees it without fallbacks), for importers: `*` from `defaultLocale`'s view (or
 * the first one), a document for each locale with localized values of its own. Items without an
 * id get the one `withBundleItemIds` gives (by position, from `seed`, the entry's id), so the
 * views must list a shared field's items in the same order.
 */
export function bundleStageDocuments(
  snapshot: SchemaSnapshot,
  model: ModelDef,
  views: Record<string, DocumentData>,
  defaultLocale: string,
  seed: string,
): Record<string, DocumentData> {
  const stored = (view: DocumentData) =>
    toStored(model, snapshot, itemIds(snapshot, model, view, seed, ""));
  const base = views[defaultLocale] ?? Object.values(views)[0] ?? {};
  const { neutral } = splitLocalized(model, snapshot, stored(base));
  const documents: Record<string, DocumentData> = {
    [NEUTRAL_LOCALE]: toApi(model, snapshot, neutral),
  };
  for (const [locale, view] of Object.entries(views)) {
    const { localized } = splitLocalized(model, snapshot, stored(view));
    if (Object.keys(localized).length > 0) {
      documents[locale] = bundleLocaleDocument(snapshot, model, neutral, localized);
    }
  }
  return documents;
}
