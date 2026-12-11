import { isComponentValue, type StoredData } from "./entryData";
import { newId } from "./ids";
import { mapRichTextComponents } from "./richText";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/**
 * How localized content is laid out in an entry's documents (docs/LOCALIZATION.md). An entry
 * has, per stage, one locale-neutral document ("*") and one document per locale:
 * - a top-level field lives in "*" unless it's `localized`, then in each locale's document;
 * - a localized component field holds its whole value (items, order, every inner field) per
 *   locale, like any localized field;
 * - a shared component field (a component field that isn't localized) keeps its structure in
 *   "*": the items with their `id`, `component` and non-localized inner fields, nested shared
 *   component fields included. Each locale's document holds, under the same field id, an
 *   overlay with that locale's values of the items' localized inner fields, keyed by item id,
 *   for every item of the field at any depth: `{ [itemId]: { [innerFieldId]: value } }`.
 *
 * Code outside this file never reads or writes overlays: it splits data with `splitLocalized`,
 * reads it with `mergeLocalized`, and prunes with `pruneOverlays`.
 */

/** Item ids are object keys in overlays, so they follow Convex's field name rules (and more). */
export const ITEM_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** One locale's document data. A chain of layers is read in order: the first value wins. */
export interface LocaleLayer {
  locale: string;
  data: StoredData;
}

/** A value `mergeLocalizedWithSources` took from a fallback locale. */
export interface InheritedValue {
  /** apiId path, as validation paths: `title`, `blocks[2].heading`. */
  path: string;
  /** The locale the value came from. */
  locale: string;
}

export interface SplitData {
  /** What goes into the "*" document. */
  neutral: StoredData;
  /** What goes into the locale's document: localized fields and overlays. */
  localized: StoredData;
}

/** An entry's documents in one stage: "*" and each locale's, by code. */
export interface StageDocuments {
  neutral: StoredData;
  locales: Record<string, StoredData>;
}

/** A field whose `localized` flag changed, in an entry model or a component model. */
export interface LocalizedToggle {
  modelId: string;
  fieldId: string;
  toLocalized: boolean;
}

type Overlay = Record<string, Record<string, unknown>>;

/** A component field whose items are shared by all locales (their structure lives in "*"). */
export function isSharedComponentField(field: Pick<FieldDef, "type" | "localized">): boolean {
  return field.type === "component" && !field.localized;
}

/**
 * Gives every component item without an id a new one (`cmp_…`), at any depth, including items
 * embedded in rich text; ids already there are kept. Works on entry-shaped data (stored or
 * merged), not on overlays.
 */
export function withItemIds(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: StoredData,
  makeId: () => string = () => newId("cmp"),
): StoredData {
  const result: StoredData = { ...data };
  for (const field of model.fields) {
    if (!(field.id in data)) continue;
    if (field.type === "richText") {
      result[field.id] = mapItems(field, data[field.id], (item) =>
        mapRichTextComponents(item, (embedded) => {
          const component = componentOf(snapshot, embedded.component);
          return {
            ...embedded,
            id: embedded.id ?? makeId(),
            data: component
              ? withItemIds(component, snapshot, embedded.data, makeId)
              : embedded.data,
          };
        }),
      );
      continue;
    }
    if (field.type !== "component") continue;
    result[field.id] = mapItems(field, data[field.id], (item) => {
      if (!isComponentValue(item)) return item;
      const component = componentOf(snapshot, item.component);
      return {
        ...item,
        id: typeof item.id === "string" ? item.id : makeId(),
        data: component ? withItemIds(component, snapshot, item.data, makeId) : item.data,
      };
    });
  }
  return result;
}

/**
 * Splits one locale's view of an entry (stored, every value resolved) into what the "*"
 * document and the locale's document hold. Localized inner values that are null or absent are
 * left out of the overlay: the locale has no value of its own there and falls back. Every item
 * of a shared component field needs an id (`withItemIds`). Fields not in the model are dropped.
 */
export function splitLocalized(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: StoredData,
): SplitData {
  const neutral: StoredData = {};
  const localized: StoredData = {};
  for (const field of model.fields) {
    const value = data[field.id];
    if (value === undefined) continue;
    if (field.localized) {
      localized[field.id] = value;
    } else if (field.type === "component") {
      const overlay: Overlay = {};
      neutral[field.id] = stripItems(snapshot, field, value, overlay);
      if (Object.keys(overlay).length > 0) localized[field.id] = overlay;
    } else {
      neutral[field.id] = value;
    }
  }
  return { neutral, localized };
}

/**
 * An entry's data as read in the locale of `layers[0]`: the "*" document's values, and each
 * localized value (top-level, or inner in a shared component's item) from the first layer that
 * has one. For inner values, null counts as none. `layers` is the locale chain's documents in
 * order, missing ones left out; a single layer gives the locale's own view, without fallbacks.
 */
export function mergeLocalized(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  neutral: StoredData,
  layers: readonly LocaleLayer[],
): StoredData {
  return resolve(model, snapshot, neutral, layers, { shared: true, legacy: true });
}

/**
 * `mergeLocalized`, also listing every value taken from a layer after the first (the editor
 * shows those as inherited from that locale).
 */
export function mergeLocalizedWithSources(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  neutral: StoredData,
  layers: readonly LocaleLayer[],
): { data: StoredData; inherited: InheritedValue[] } {
  const inherited: InheritedValue[] = [];
  const data = resolve(model, snapshot, neutral, layers, { shared: true, legacy: true, inherited });
  return { data, inherited };
}

/**
 * What a locale's document itself holds, in entry shape: its fields, and for each shared
 * component field the structure's items holding only this locale's localized inner values.
 * Search text, asset usage and other per-document indexes read documents through this.
 */
export function localeDocumentValues(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  neutral: StoredData,
  localeData: StoredData,
): StoredData {
  return resolve(model, snapshot, neutral, [{ locale: "", data: localeData }], {
    shared: false,
    legacy: false,
  });
}

/**
 * The locale document `localeData` without the overlay values of items that are no longer in
 * the structure (`neutral`); null when nothing needs pruning.
 */
export function pruneOverlays(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  neutral: StoredData,
  localeData: StoredData,
): StoredData | null {
  let result: StoredData | null = null;
  for (const field of model.fields) {
    if (!isSharedComponentField(field)) continue;
    const overlay = asOverlay(localeData[field.id]);
    if (!overlay) continue;
    const ids = new Set<string>();
    collectStructureIds(snapshot, field, neutral[field.id], ids);
    const kept = Object.entries(overlay).filter(([id]) => ids.has(id));
    if (kept.length === Object.keys(overlay).length) continue;
    result ??= { ...localeData };
    if (kept.length === 0) delete result[field.id];
    else result[field.id] = Object.fromEntries(kept);
  }
  return result;
}

/**
 * The documents of one stage after a field's `localized` flag changed from `before` to
 * `after` (docs/LOCALIZATION.md, "Schema changes"), wherever the field occurs in the entry:
 * - an inner or top-level field turned localized: its shared value moves to the default
 *   locale's document;
 * - turned shared: the default locale's value (else the shared one) becomes shared, other
 *   locales' values are dropped;
 * - a component field turned localized: every locale with a document, and the default locale,
 *   gets a full copy: the structure with its own values, missing localized values filled from
 *   its fallback chain (`chains`), item ids kept;
 * - a component field turned shared: the default locale's value becomes the structure, other
 *   locales keep their localized inner values of items with the same id; items only they had
 *   are dropped.
 */
export function relocalizeStage(args: {
  modelId: string;
  before: SchemaSnapshot;
  after: SchemaSnapshot;
  toggle: LocalizedToggle;
  docs: StageDocuments;
  defaultLocale: string;
  chains: Readonly<Record<string, readonly string[]>>;
}): StageDocuments {
  const { before, after, toggle, docs, defaultLocale } = args;
  const modelBefore = before.models.find((model) => model.id === args.modelId);
  const fieldBefore = before.models
    .find((model) => model.id === toggle.modelId)
    ?.fields.find((field) => field.id === toggle.fieldId);
  const fieldAfter = after.models
    .find((model) => model.id === toggle.modelId)
    ?.fields.find((field) => field.id === toggle.fieldId);
  if (!modelBefore || !fieldBefore || !fieldAfter) return docs;

  const views = ownViews(modelBefore, before, docs, defaultLocale);
  // Where the field's values sit in a view: the entry, or items of its model, by item id.
  const holders = (data: StoredData) =>
    occurrences(before, modelBefore, data, toggle.modelId, null, new Map());
  const fieldId = toggle.fieldId;
  if (fieldBefore.type !== "component") {
    // Turned localized: only the default locale keeps the value it read from the structure.
    if (toggle.toLocalized) {
      for (const [locale, view] of Object.entries(views)) {
        if (locale === defaultLocale) continue;
        for (const holder of holders(view).values()) delete holder[fieldId];
      }
    }
    // Turned shared: the structure comes from the default locale's view, which reads its own
    // value (else the shared one); the other locales' values aren't kept.
  } else if (toggle.toLocalized) {
    for (const [locale, view] of Object.entries(views)) {
      const chain = args.chains[locale] ?? [locale];
      const layers = chain.flatMap((code) => {
        const data = docs.locales[code];
        return data ? [{ locale: code, data }] : [];
      });
      const full = holders(mergeLocalized(modelBefore, before, docs.neutral, layers));
      for (const [id, holder] of holders(view)) {
        const source = full.get(id)?.[fieldId];
        if (source === undefined) delete holder[fieldId];
        else holder[fieldId] = source;
      }
    }
  } else {
    const base = holders(views[defaultLocale] ?? {});
    for (const [locale, view] of Object.entries(views)) {
      if (locale === defaultLocale) continue;
      for (const [id, holder] of holders(view)) {
        const structure = base.get(id)?.[fieldId];
        if (structure === undefined) delete holder[fieldId];
        else holder[fieldId] = graft(after, fieldAfter, structure, holder[fieldId]);
      }
    }
  }
  return resplit(after, args.modelId, docs, views, defaultLocale);
}

/**
 * The documents of one stage laid out anew under the schema: localized inner values left in
 * the structure (stored before component fields could be localized) move to the default
 * locale's overlay. Every item needs an id.
 */
export function normalizeStage(args: {
  model: ModelDef;
  snapshot: SchemaSnapshot;
  docs: StageDocuments;
  defaultLocale: string;
}): StageDocuments {
  const { model, snapshot, docs, defaultLocale } = args;
  const views = ownViews(model, snapshot, docs, defaultLocale);
  return resplit(snapshot, model.id, docs, views, defaultLocale);
}

/**
 * Several `localized` changes applied together (`toggles`, in order, ending at `after`): the
 * schema before each is `after` with that and the later toggles' flags reversed, and each moves
 * the stage's documents with `relocalizeStage`.
 */
export function replayLocalizedToggles(args: {
  modelId: string;
  after: SchemaSnapshot;
  toggles: readonly LocalizedToggle[];
  docs: StageDocuments;
  defaultLocale: string;
  chains: Readonly<Record<string, readonly string[]>>;
}): StageDocuments {
  const { after, toggles } = args;
  const flip = (snapshot: SchemaSnapshot, toggle: LocalizedToggle, localized: boolean) => ({
    ...snapshot,
    models: snapshot.models.map((model) =>
      model.id === toggle.modelId
        ? {
            ...model,
            fields: model.fields.map((field) =>
              field.id === toggle.fieldId ? { ...field, localized } : field,
            ),
          }
        : model,
    ),
  });
  let before = toggles.reduce(
    (snapshot, toggle) => flip(snapshot, toggle, !toggle.toLocalized),
    after,
  );
  let docs = args.docs;
  for (const toggle of toggles) {
    const next = flip(before, toggle, toggle.toLocalized);
    docs = relocalizeStage({ ...args, before, after: next, toggle, docs });
    before = next;
  }
  return docs;
}

/**
 * The `localized` changes that stored documents (written under an older schema, e.g. trashed
 * ones) still need, read from where component values sit: a component field (top-level or
 * inner) or inner field now localized whose values are in the structure, or now shared whose
 * values are in locale documents. Top-level fields of other types aren't included.
 */
export function localizationDrift(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  docs: StageDocuments,
): LocalizedToggle[] {
  const found = new Map<string, LocalizedToggle>();
  const add = (owner: ModelDef, field: FieldDef) =>
    found.set(`${owner.id}:${field.id}`, {
      modelId: owner.id,
      fieldId: field.id,
      toLocalized: field.localized,
    });
  const locales = Object.values(docs.locales);
  // Items of the structure by id, with their component, to read overlays against.
  const items = new Map<string, ModelDef>();
  const walk = (owner: ModelDef, data: Record<string, unknown>) => {
    for (const field of owner.fields) {
      if (field.type !== "component") continue;
      mapItems(field, data[field.id], (item) => {
        if (!isComponentValue(item)) return item;
        const component = componentOf(snapshot, item.component);
        if (!component) return item;
        if (typeof item.id === "string") items.set(item.id, component);
        // An inner value in the structure: shared then. A localized one now was shared.
        for (const inner of component.fields) {
          if (inner.localized && inner.id in item.data) add(component, inner);
        }
        walk(component, item.data);
        return item;
      });
    }
  };
  for (const field of model.fields) {
    if (field.type !== "component") continue;
    const inNeutral = field.id in docs.neutral;
    if (field.localized && inNeutral) add(model, field);
    if (!field.localized && !inNeutral && locales.some((data) => field.id in data)) {
      add(model, field);
    }
  }
  walk(model, docs.neutral);
  // An overlay value of a field that's shared now: it was localized then.
  for (const data of locales) {
    for (const field of model.fields) {
      if (!isSharedComponentField(field) || !(field.id in docs.neutral)) continue;
      for (const [id, values] of Object.entries(asOverlay(data[field.id]) ?? {})) {
        const component = items.get(id);
        if (!component) continue;
        for (const inner of component.fields) {
          if (!inner.localized && inner.id in values) add(component, inner);
        }
      }
    }
  }
  return [...found.values()];
}

/** Whether the model's documents hold searchable text: "*" ones, locale ones. */
export function searchableLocations(
  model: ModelDef,
  snapshot: SchemaSnapshot,
): { neutral: boolean; localized: boolean } {
  const found = { neutral: false, localized: false };
  const visit = (owner: ModelDef, inLocale: boolean, seen: Set<string>) => {
    for (const field of owner.fields) {
      const here = inLocale || field.localized;
      if (field.searchable) found[here ? "localized" : "neutral"] = true;
      if (field.type !== "component") continue;
      for (const id of field.config?.allowedComponentIds ?? []) {
        const component = componentOf(snapshot, id);
        if (!component || seen.has(id)) continue;
        visit(component, here, new Set([...seen, id]));
      }
    }
  };
  visit(model, false, new Set());
  return found;
}

/** Each locale's own view under `snapshot`: only the default locale reads legacy values. */
function ownViews(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  docs: StageDocuments,
  defaultLocale: string,
): Record<string, StoredData> {
  const locales = [...new Set([defaultLocale, ...Object.keys(docs.locales)])];
  return Object.fromEntries(
    locales.map((locale) => [
      locale,
      resolve(model, snapshot, docs.neutral, [{ locale, data: docs.locales[locale] ?? {} }], {
        shared: true,
        legacy: locale === defaultLocale,
      }),
    ]),
  );
}

/** Documents from each locale's view: "*" from the default locale's, overlays from each own. */
function resplit(
  snapshot: SchemaSnapshot,
  modelId: string,
  docs: StageDocuments,
  views: Record<string, StoredData>,
  defaultLocale: string,
): StageDocuments {
  const model = snapshot.models.find((candidate) => candidate.id === modelId);
  if (!model) return docs;
  const result: StageDocuments = {
    neutral: splitLocalized(model, snapshot, views[defaultLocale] ?? {}).neutral,
    locales: {},
  };
  for (const [locale, view] of Object.entries(views)) {
    const { localized } = splitLocalized(model, snapshot, view);
    if (locale in docs.locales || Object.keys(localized).length > 0) {
      result.locales[locale] = localized;
    }
  }
  return result;
}

interface ResolveOptions {
  /** Keep non-localized values (a full view); otherwise only the layer's own values. */
  shared: boolean;
  /** Read a localized inner value left in the structure when no layer has one. */
  legacy: boolean;
  inherited?: InheritedValue[];
}

function resolve(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  neutral: StoredData,
  layers: readonly LocaleLayer[],
  options: ResolveOptions,
): StoredData {
  const sharedFields = new Map(
    model.fields.filter(isSharedComponentField).map((field) => [field.id, field]),
  );
  const fieldsById = new Map(model.fields.map((field) => [field.id, field]));
  const result: StoredData = options.shared ? { ...neutral } : {};
  layers.forEach((layer, index) => {
    for (const [key, value] of Object.entries(layer.data)) {
      if (sharedFields.has(key) || key in result) continue;
      // An emptied value (the editor saves a cleared field as null) is no value of the locale's
      // own: it falls back, as the editor and `localeStatus` show it. The last layer keeps it,
      // so a field that's empty everywhere still reads as empty rather than absent.
      const empty = value === null || value === "" || (Array.isArray(value) && value.length === 0);
      if (empty && index < layers.length - 1) continue;
      result[key] = value;
      const field = fieldsById.get(key);
      if (index > 0 && field) options.inherited?.push({ path: field.apiId, locale: layer.locale });
    }
  });
  for (const field of sharedFields.values()) {
    if (!(field.id in neutral)) continue;
    const fieldOverlays = layers.map((layer) => asOverlay(layer.data[field.id]));
    result[field.id] = resolveItems(snapshot, field, neutral[field.id], field.apiId, {
      ...options,
      overlays: fieldOverlays,
      locales: layers.map((layer) => layer.locale),
    });
  }
  return result;
}

function resolveItems(
  snapshot: SchemaSnapshot,
  field: FieldDef,
  value: unknown,
  path: string,
  options: ResolveOptions & { overlays: (Overlay | undefined)[]; locales: string[] },
): unknown {
  return mapItems(field, value, (item, index) => {
    if (!isComponentValue(item)) return item;
    const component = componentOf(snapshot, item.component);
    if (!component) return options.shared ? item : { ...item, data: {} };
    const itemPath = index === undefined ? path : `${path}[${index}]`;
    const data: Record<string, unknown> = options.shared ? { ...item.data } : {};
    for (const inner of component.fields) {
      if (inner.localized) {
        if (!options.legacy) delete data[inner.id];
        const at = options.overlays.findIndex((overlay) =>
          hasValue(overlayEntry(overlay, item.id)?.[inner.id]),
        );
        if (at < 0) continue;
        data[inner.id] = overlayEntry(options.overlays[at], item.id)?.[inner.id];
        const locale = options.locales[at];
        if (at > 0 && locale !== undefined) {
          options.inherited?.push({ path: `${itemPath}.${inner.apiId}`, locale });
        }
      } else if (inner.type === "component" && inner.id in item.data) {
        data[inner.id] = resolveItems(
          snapshot,
          inner,
          item.data[inner.id],
          `${itemPath}.${inner.apiId}`,
          options,
        );
      }
    }
    return { ...item, data };
  });
}

function stripItems(
  snapshot: SchemaSnapshot,
  field: FieldDef,
  value: unknown,
  overlay: Overlay,
): unknown {
  return mapItems(field, value, (item) => {
    if (!isComponentValue(item)) return item;
    const component = componentOf(snapshot, item.component);
    if (!component) return item;
    if (typeof item.id !== "string") {
      throw new Error(`A ${component.apiId} item has no id: give items ids before splitting`);
    }
    const data: Record<string, unknown> = { ...item.data };
    const own: Record<string, unknown> = {};
    for (const inner of component.fields) {
      if (!(inner.id in data)) continue;
      const innerValue = data[inner.id];
      if (inner.localized) {
        delete data[inner.id];
        if (hasValue(innerValue)) own[inner.id] = innerValue;
      } else if (inner.type === "component") {
        data[inner.id] = stripItems(snapshot, inner, innerValue, overlay);
      }
    }
    if (Object.keys(own).length > 0) overlay[item.id] = own;
    return { ...item, data };
  });
}

/** The ids of a shared component field's items, at every depth of its structure. */
function collectStructureIds(
  snapshot: SchemaSnapshot,
  field: FieldDef,
  value: unknown,
  ids: Set<string>,
): void {
  mapItems(field, value, (item) => {
    if (!isComponentValue(item)) return item;
    if (typeof item.id === "string") ids.add(item.id);
    const component = componentOf(snapshot, item.component);
    for (const inner of component?.fields ?? []) {
      if (isSharedComponentField(inner)) {
        collectStructureIds(snapshot, inner, item.data[inner.id], ids);
      }
    }
    return item;
  });
}

/**
 * The places `ownerId`'s fields hold values in an entry's view: the entry itself when it's
 * the owner, and each item of the owner component in its shared structure, by item id.
 */
function occurrences(
  snapshot: SchemaSnapshot,
  model: ModelDef,
  data: Record<string, unknown>,
  ownerId: string,
  id: string | null,
  found: Map<string | null, Record<string, unknown>>,
): Map<string | null, Record<string, unknown>> {
  if (model.id === ownerId) found.set(id, data);
  for (const field of model.fields) {
    if (!isSharedComponentField(field)) continue;
    mapItems(field, data[field.id], (item) => {
      if (!isComponentValue(item)) return item;
      const component = componentOf(snapshot, item.component);
      if (component) {
        occurrences(snapshot, component, item.data, ownerId, item.id ?? null, found);
      }
      return item;
    });
  }
  return found;
}

/**
 * The default locale's value of a component field turned shared (`structure`), carrying one
 * other locale's localized inner values (`own`, its former value) for items with the same id.
 */
function graft(
  snapshot: SchemaSnapshot,
  field: FieldDef,
  structure: unknown,
  own: unknown,
): unknown {
  const ownItems = new Map<string, Record<string, unknown>>();
  const index = (owner: FieldDef, value: unknown) =>
    mapItems(owner, value, (item) => {
      if (!isComponentValue(item)) return item;
      if (typeof item.id === "string") ownItems.set(item.id, item.data);
      for (const inner of componentOf(snapshot, item.component)?.fields ?? []) {
        if (inner.type === "component") index(inner, item.data[inner.id]);
      }
      return item;
    });
  index(field, own);
  const carry = (owner: FieldDef, value: unknown): unknown =>
    mapItems(owner, value, (item) => {
      if (!isComponentValue(item)) return item;
      const component = componentOf(snapshot, item.component);
      if (!component) return item;
      const source = typeof item.id === "string" ? ownItems.get(item.id) : undefined;
      const data: Record<string, unknown> = { ...item.data };
      for (const inner of component.fields) {
        if (inner.localized) {
          const value = source?.[inner.id];
          if (hasValue(value)) data[inner.id] = value;
          else delete data[inner.id];
        } else if (inner.type === "component" && inner.id in data) {
          data[inner.id] = carry(inner, data[inner.id]);
        }
      }
      return { ...item, data };
    });
  return carry(field, structure);
}

function componentOf(snapshot: SchemaSnapshot, id: string): ModelDef | undefined {
  return snapshot.models.find((model) => model.id === id && model.kind === "component");
}

function mapItems(
  field: Pick<FieldDef, "list">,
  value: unknown,
  mapItem: (item: unknown, index: number | undefined) => unknown,
): unknown {
  if (value === null || value === undefined) return value;
  if (field.list && Array.isArray(value)) return value.map((item, index) => mapItem(item, index));
  return mapItem(value, undefined);
}

function asOverlay(value: unknown): Overlay | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined;
  return isComponentValue(value) ? undefined : (value as Overlay);
}

function overlayEntry(
  overlay: Overlay | undefined,
  id: string | undefined,
): Record<string, unknown> | undefined {
  const entry = overlay && id !== undefined ? overlay[id] : undefined;
  return typeof entry === "object" && entry !== null && !Array.isArray(entry) ? entry : undefined;
}

function hasValue(value: unknown): boolean {
  return value !== undefined && value !== null;
}
