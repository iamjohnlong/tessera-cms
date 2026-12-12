import {
  type ComponentValue,
  type FieldDef,
  isComponentValue,
  isMissingValue,
  isSharedComponentField,
  localeDocumentValues,
  type ModelDef,
  type SchemaSnapshot,
  type StoredData,
} from "@tessera-cms/core";

/**
 * Component items addressed by their stable ids (docs/LOCALIZATION.md, "Components"), for code
 * that works on values inside blocks: AI translation, content agents, find & replace and
 * translation status. Reads entry-shaped data only (API data by apiId, or stored data by field
 * id); overlays are read through `localeDocumentValues`, never directly.
 */

/** How the data is keyed: API data by apiId (components by apiId), stored data by id. */
export type DataShape = "api" | "stored";

/** One component item somewhere in an entry's data. */
export interface ItemRef {
  /** The entry's top-level field the item is in (at any depth). */
  field: FieldDef;
  id: string;
  component: ModelDef;
  data: Record<string, unknown>;
  /** By item id: `blocks[id=cmp_x]`, `blocks[id=cmp_x].items[id=cmp_y]`, `seo`. */
  path: string;
  /** By position, as validation reports paths: `blocks[2]`, `seo`. */
  positionPath: string;
  /** For people: the field, then each item's type and position: ["Blocks", "Hero #2"]. */
  labels: string[];
  /**
   * Whether the item is inside a localized component field (or is one's item): all its values
   * belong to the locale. Otherwise only its `localized` inner fields do.
   */
  perLocale: boolean;
}

/** A value of one inner field of one item: what agents suggest and translation writes. */
export interface InnerTarget {
  /** The item's id. */
  id: string;
  /** The inner field's stable id. */
  fieldId: string;
}

/** The key a field's value has in data of `shape`. */
export const keyOf = (field: FieldDef, shape: DataShape) =>
  shape === "api" ? field.apiId : field.id;

/** A component model by an item's `component` (its id when stored, its apiId at the API). */
export function itemComponent(
  snapshot: SchemaSnapshot,
  component: string,
  shape: DataShape,
): ModelDef | undefined {
  return snapshot.models.find(
    (model) =>
      model.kind === "component" &&
      (shape === "api" ? model.apiId === component : model.id === component),
  );
}

/** Every component item in the data, at any depth, in document order. */
export function itemsOf(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: Record<string, unknown>,
  shape: DataShape,
): ItemRef[] {
  const found: ItemRef[] = [];
  for (const field of model.fields) {
    if (field.type !== "component") continue;
    walk(snapshot, shape, field, field, data[keyOf(field, shape)], found, {
      path: field.apiId,
      positionPath: field.apiId,
      labels: [field.displayName],
      perLocale: field.localized,
    });
  }
  return found;
}

function walk(
  snapshot: SchemaSnapshot,
  shape: DataShape,
  owner: FieldDef,
  top: FieldDef,
  value: unknown,
  found: ItemRef[],
  at: { path: string; positionPath: string; labels: string[]; perLocale: boolean },
): void {
  const items: [unknown, number | undefined][] =
    owner.list && Array.isArray(value)
      ? value.map((item, index) => [item, index])
      : [[value, undefined]];
  for (const [item, index] of items) {
    if (!isComponentValue(item) || typeof item.id !== "string") continue;
    const component = itemComponent(snapshot, item.component, shape);
    if (!component) continue;
    const ref: ItemRef = {
      field: top,
      id: item.id,
      component,
      data: item.data,
      path: index === undefined ? at.path : `${at.path}[id=${item.id}]`,
      positionPath: index === undefined ? at.positionPath : `${at.positionPath}[${index}]`,
      // A single component's field already names it; list items say which one they are.
      labels:
        index === undefined ? at.labels : [...at.labels, `${component.displayName} #${index + 1}`],
      perLocale: at.perLocale,
    };
    found.push(ref);
    for (const inner of component.fields) {
      if (inner.type !== "component") continue;
      walk(snapshot, shape, inner, top, item.data[keyOf(inner, shape)], found, {
        path: `${ref.path}.${inner.apiId}`,
        positionPath: `${ref.positionPath}.${inner.apiId}`,
        labels: [...ref.labels, inner.displayName],
        perLocale: ref.perLocale || inner.localized,
      });
    }
  }
}

/** Where an inner value is, for people and for validation paths; null when it's gone. */
export function locateInner(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: Record<string, unknown>,
  shape: DataShape,
  target: InnerTarget,
): { item: ItemRef; inner: FieldDef; path: string; positionPath: string; labels: string[] } | null {
  const item = itemsOf(model, snapshot, data, shape).find(
    (candidate) => candidate.id === target.id,
  );
  const inner = item?.component.fields.find((field) => field.id === target.fieldId);
  if (!item || !inner) return null;
  return {
    item,
    inner,
    path: `${item.path}.${inner.apiId}`,
    positionPath: `${item.positionPath}.${inner.apiId}`,
    labels: [...item.labels, inner.displayName],
  };
}

/**
 * A position path (`blocks[2].heading`, as validation and find & replace report them) for
 * people: each field's display name, and each item's type and position
 * (["Blocks", "Hero #3", "Heading"]). Positions in non-component lists are left out.
 */
export function pathLabels(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: Record<string, unknown>,
  shape: DataShape,
  path: string,
): string[] {
  const labels: string[] = [];
  let owner: ModelDef | undefined = model;
  let values: Record<string, unknown> | undefined = data;
  for (const segment of path.split(".")) {
    const [, apiId, index] = /^([^[]+)(?:\[(\d+)\])?$/.exec(segment) ?? [];
    const field = owner?.fields.find((candidate) => candidate.apiId === apiId);
    if (!field) break;
    labels.push(field.displayName);
    if (field.type !== "component") break;
    const value = values?.[keyOf(field, shape)];
    const item: unknown =
      index === undefined ? value : Array.isArray(value) ? value[Number(index)] : undefined;
    if (!isComponentValue(item)) break;
    owner = itemComponent(snapshot, item.component, shape);
    values = item.data;
    if (owner && index !== undefined) labels.push(`${owner.displayName} #${Number(index) + 1}`);
  }
  return labels;
}

/**
 * A component field's value with inner values replaced, by item id and inner field id (`null`
 * clears one); items and fields not named stay as they are.
 */
export function withInnerValues(
  snapshot: SchemaSnapshot,
  shape: DataShape,
  field: FieldDef,
  value: unknown,
  changes: ReadonlyMap<string, Record<string, unknown>>,
): unknown {
  const visit = (owner: FieldDef, current: unknown): unknown => {
    const mapItem = (item: unknown): unknown => {
      if (!isComponentValue(item)) return item;
      const component = itemComponent(snapshot, item.component, shape);
      if (!component) return item;
      const own = typeof item.id === "string" ? changes.get(item.id) : undefined;
      const data: Record<string, unknown> = { ...item.data };
      for (const inner of component.fields) {
        const key = keyOf(inner, shape);
        if (own && inner.id in own) data[key] = own[inner.id];
        else if (inner.type === "component" && key in data) data[key] = visit(inner, data[key]);
      }
      const next: ComponentValue = { ...item, data };
      return next;
    };
    if (current === null || current === undefined) return current;
    return owner.list && Array.isArray(current) ? current.map(mapItem) : mapItem(current);
  };
  return visit(field, value);
}

/**
 * The localized values a locale's document holds of its own, as keys: a top-level localized
 * field by its id, a localized inner field of a shared component's item by `itemId/fieldId`
 * (a localized component field, top-level or inner, counts as one value). Empty values don't
 * count. `neutral` is the stage's "*" document data.
 */
export function ownLocalizedValues(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  neutral: StoredData,
  localeData: StoredData,
): Set<string> {
  const keys = new Set<string>();
  for (const field of model.fields) {
    if (field.localized && !isMissingValue(localeData[field.id])) keys.add(field.id);
  }
  if (!model.fields.some(isSharedComponentField)) return keys;
  const own = localeDocumentValues(model, snapshot, neutral, localeData);
  const shared = { ...model, fields: model.fields.filter(isSharedComponentField) };
  for (const item of itemsOf(shared, snapshot, own, "stored")) {
    if (item.perLocale) continue;
    for (const inner of item.component.fields) {
      if (inner.localized && !isMissingValue(item.data[inner.id])) {
        keys.add(`${item.id}/${inner.id}`);
      }
    }
  }
  return keys;
}

/**
 * Whether entries of the model hold localized values: a localized field, or a localized inner
 * field of a component its shared component fields allow (at any depth).
 */
export function hasLocalizedContent(model: ModelDef, snapshot: SchemaSnapshot): boolean {
  const visit = (owner: ModelDef, seen: ReadonlySet<string>): boolean =>
    owner.fields.some((field) => {
      if (field.localized) return true;
      if (field.type !== "component") return false;
      return (field.config?.allowedComponentIds ?? []).some((id) => {
        const component = itemComponent(snapshot, id, "stored");
        return Boolean(component && !seen.has(id) && visit(component, new Set([...seen, id])));
      });
    });
  return visit(model, new Set());
}
