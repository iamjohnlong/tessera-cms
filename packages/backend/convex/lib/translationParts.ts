import {
  type ApiData,
  type FieldDef,
  isMissingValue,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { itemComponent, itemsOf, withInnerValues } from "./itemPaths";

/**
 * What AI translation (convex/translate.ts) and the Translator agent (lib/agentWork.ts) translate
 * inside component fields (docs/LOCALIZATION.md, "Components"):
 * - a shared component field (not localized): the localized text fields of its items, per item
 *   id; the items themselves are the same in every locale;
 * - a localized component field: the text fields of its items, the whole value being the
 *   locale's own.
 * Nested component fields follow the same rules.
 */

/** Field types translation writes; rich text is translated text node by text node. */
export const TRANSLATED_TYPES: Partial<Record<FieldDef["type"], true>> = {
  string: true,
  text: true,
  markdown: true,
  richText: true,
};

/** A single text value translation writes. */
export const isTranslatedText = (field: FieldDef) =>
  Boolean(TRANSLATED_TYPES[field.type]) && !field.list;

/** One text value inside a component field. */
export interface TranslationPart {
  /** Unique among the entry's parts; segment ids start with it. */
  key: string;
  /** By item id: `blocks[id=cmp_x].heading`. */
  path: string;
  /** For people: ["Blocks", "Hero #2", "Heading"]. */
  labels: string[];
  itemId: string;
  /** The inner field's apiId and stable id. */
  field: string;
  fieldId: string;
  inner: FieldDef;
  value: unknown;
}

/**
 * Whether a component field holds text translation writes: localized text inner fields
 * (shared), or any text inner field (localized), at any depth.
 */
export function hasTranslatableText(field: FieldDef, snapshot: SchemaSnapshot): boolean {
  const visit = (owner: FieldDef, perLocale: boolean, seen: ReadonlySet<string>): boolean =>
    (owner.config?.allowedComponentIds ?? []).some((id) => {
      const component = itemComponent(snapshot, id, "stored");
      if (!component || seen.has(id)) return false;
      const next = new Set([...seen, id]);
      return component.fields.some((inner) =>
        inner.type === "component"
          ? visit(inner, perLocale || inner.localized, next)
          : isTranslatedText(inner) && (perLocale || inner.localized),
      );
    });
  return field.type === "component" && visit(field, field.localized, new Set());
}

/** The non-empty text values translation writes in a component field of `data` (API data). */
export function translationParts(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: ApiData,
  field: FieldDef,
): TranslationPart[] {
  return itemsOf({ ...model, fields: [field] }, snapshot, data, "api").flatMap((item) =>
    item.component.fields
      .filter(
        (inner) =>
          isTranslatedText(inner) &&
          (item.perLocale || inner.localized) &&
          inner.visibility !== "hidden" &&
          !isMissingValue(item.data[inner.apiId]),
      )
      .map((inner) => ({
        key: `${field.apiId}.${item.id}.${inner.apiId}`,
        path: `${item.path}.${inner.apiId}`,
        labels: [...item.labels, inner.displayName],
        itemId: item.id,
        field: inner.apiId,
        fieldId: inner.id,
        inner,
        value: item.data[inner.apiId],
      })),
  );
}

/**
 * A component field's value in the target locale with the translated parts (null for parts
 * left untranslated):
 * - shared: the target's own value (`target`) with the translated values of the items'
 *   localized inner fields; a localized component field inside an item takes the source's,
 *   translated. Null when nothing was translated.
 * - localized: the source's value (items and ids kept) translated; null unless every part was.
 */
export function translatedComponent(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  args: {
    field: FieldDef;
    source: unknown;
    target: unknown;
    parts: readonly (TranslationPart & { suggestion: unknown })[];
  },
): unknown {
  const { field, parts } = args;
  const done = parts.filter((part) => part.suggestion !== null);
  if (done.length === 0) return null;
  const byItem = new Map<string, Record<string, unknown>>();
  for (const part of done) {
    byItem.set(part.itemId, { ...byItem.get(part.itemId), [part.fieldId]: part.suggestion });
  }
  const translated = withInnerValues(snapshot, "api", field, args.source, byItem);
  if (field.localized) return done.length === parts.length ? translated : null;
  const changes = new Map<string, Record<string, unknown>>();
  for (const item of itemsOf(
    { ...model, fields: [field] },
    snapshot,
    { [field.apiId]: translated },
    "api",
  )) {
    if (item.perLocale) continue;
    const own: Record<string, unknown> = {};
    for (const inner of item.component.fields) {
      if (!inner.localized) continue;
      const prefix = `${item.path}.${inner.apiId}`;
      const touched = done.some(
        (part) =>
          part.path === prefix ||
          part.path.startsWith(`${prefix}.`) ||
          part.path.startsWith(`${prefix}[`),
      );
      if (touched) own[inner.id] = item.data[inner.apiId];
    }
    if (Object.keys(own).length > 0) changes.set(item.id, own);
  }
  return changes.size > 0 ? withInnerValues(snapshot, "api", field, args.target, changes) : null;
}
