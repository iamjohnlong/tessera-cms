import { type StoredData } from "./entryData.js";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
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
export declare const ITEM_ID_PATTERN: RegExp;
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
/** A component field whose items are shared by all locales (their structure lives in "*"). */
export declare function isSharedComponentField(field: Pick<FieldDef, "type" | "localized">): boolean;
/**
 * Gives every component item without an id a new one (`cmp_…`), at any depth, including items
 * embedded in rich text; ids already there are kept. Works on entry-shaped data (stored or
 * merged), not on overlays.
 */
export declare function withItemIds(model: ModelDef, snapshot: SchemaSnapshot, data: StoredData, makeId?: () => string): StoredData;
/**
 * Splits one locale's view of an entry (stored, every value resolved) into what the "*"
 * document and the locale's document hold. Localized inner values that are null or absent are
 * left out of the overlay: the locale has no value of its own there and falls back. Every item
 * of a shared component field needs an id (`withItemIds`). Fields not in the model are dropped.
 */
export declare function splitLocalized(model: ModelDef, snapshot: SchemaSnapshot, data: StoredData): SplitData;
/**
 * An entry's data as read in the locale of `layers[0]`: the "*" document's values, and each
 * localized value (top-level, or inner in a shared component's item) from the first layer that
 * has one. For inner values, null counts as none. `layers` is the locale chain's documents in
 * order, missing ones left out; a single layer gives the locale's own view, without fallbacks.
 */
export declare function mergeLocalized(model: ModelDef, snapshot: SchemaSnapshot, neutral: StoredData, layers: readonly LocaleLayer[]): StoredData;
/**
 * `mergeLocalized`, also listing every value taken from a layer after the first (the editor
 * shows those as inherited from that locale).
 */
export declare function mergeLocalizedWithSources(model: ModelDef, snapshot: SchemaSnapshot, neutral: StoredData, layers: readonly LocaleLayer[]): {
    data: StoredData;
    inherited: InheritedValue[];
};
/**
 * What a locale's document itself holds, in entry shape: its fields, and for each shared
 * component field the structure's items holding only this locale's localized inner values.
 * Search text, asset usage and other per-document indexes read documents through this.
 */
export declare function localeDocumentValues(model: ModelDef, snapshot: SchemaSnapshot, neutral: StoredData, localeData: StoredData): StoredData;
/**
 * The locale document `localeData` without the overlay values of items that are no longer in
 * the structure (`neutral`); null when nothing needs pruning.
 */
export declare function pruneOverlays(model: ModelDef, snapshot: SchemaSnapshot, neutral: StoredData, localeData: StoredData): StoredData | null;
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
export declare function relocalizeStage(args: {
    modelId: string;
    before: SchemaSnapshot;
    after: SchemaSnapshot;
    toggle: LocalizedToggle;
    docs: StageDocuments;
    defaultLocale: string;
    chains: Readonly<Record<string, readonly string[]>>;
}): StageDocuments;
/**
 * The documents of one stage laid out anew under the schema: localized inner values left in
 * the structure (stored before component fields could be localized) move to the default
 * locale's overlay. Every item needs an id.
 */
export declare function normalizeStage(args: {
    model: ModelDef;
    snapshot: SchemaSnapshot;
    docs: StageDocuments;
    defaultLocale: string;
}): StageDocuments;
/**
 * Several `localized` changes applied together (`toggles`, in order, ending at `after`): the
 * schema before each is `after` with that and the later toggles' flags reversed, and each moves
 * the stage's documents with `relocalizeStage`.
 */
export declare function replayLocalizedToggles(args: {
    modelId: string;
    after: SchemaSnapshot;
    toggles: readonly LocalizedToggle[];
    docs: StageDocuments;
    defaultLocale: string;
    chains: Readonly<Record<string, readonly string[]>>;
}): StageDocuments;
/**
 * The `localized` changes that stored documents (written under an older schema, e.g. trashed
 * ones) still need, read from where component values sit: a component field (top-level or
 * inner) or inner field now localized whose values are in the structure, or now shared whose
 * values are in locale documents. Top-level fields of other types aren't included.
 */
export declare function localizationDrift(model: ModelDef, snapshot: SchemaSnapshot, docs: StageDocuments): LocalizedToggle[];
/** Whether the model's documents hold searchable text: "*" ones, locale ones. */
export declare function searchableLocations(model: ModelDef, snapshot: SchemaSnapshot): {
    neutral: boolean;
    localized: boolean;
};
