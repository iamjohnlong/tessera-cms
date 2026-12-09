import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/**
 * Localized inner values of shared component fields, read and rewritten in entry-shaped data
 * keyed by apiId: API data, or the Studio's form values (both hold items as `{ id, component,
 * data }`, `component` being the component's apiId). A value is named by its item's id and the
 * inner field's apiId (`innerValueKey`), which stays right however the items are reordered.
 * How the values are stored is `localizedData.ts`'s business (docs/LOCALIZATION.md).
 */

/** An item of a component field, as API data and form values hold it. */
interface Item {
  id?: unknown;
  component: string;
  data: Record<string, unknown>;
}

const isItem = (value: unknown): value is Item =>
  typeof value === "object" &&
  value !== null &&
  "component" in value &&
  typeof value.component === "string" &&
  "data" in value &&
  typeof value.data === "object" &&
  value.data !== null;

/** Names one localized inner value: `cmp_x1y2z3.heading`. */
export const innerValueKey = (itemId: string, apiId: string): string => `${itemId}.${apiId}`;

/**
 * Whether `field` is a shared component field (not localized) whose items have localized inner
 * fields, at any depth of nested shared component fields.
 */
export function hasLocalizedInner(
  snapshot: SchemaSnapshot,
  field: Pick<FieldDef, "type" | "localized" | "config">,
  seen: Set<string> = new Set(),
): boolean {
  if (field.type !== "component" || field.localized) return false;
  return (field.config?.allowedComponentIds ?? []).some((id) => {
    if (seen.has(id)) return false;
    seen.add(id);
    const component = snapshot.models.find((model) => model.id === id);
    return (
      component?.kind === "component" &&
      component.fields.some((inner) => inner.localized || hasLocalizedInner(snapshot, inner, seen))
    );
  });
}

/**
 * `value` (a shared component field's value) with each localized inner value of its items, at
 * any depth, replaced by what `update` returns for it; `undefined` leaves the value out (the
 * locale has none of its own). Items without an id are left as they are. Values of other
 * fields, and of localized component fields, come back unchanged.
 */
export function mapLocalizedInner(
  snapshot: SchemaSnapshot,
  field: Pick<FieldDef, "type" | "localized">,
  value: unknown,
  update: (itemId: string, inner: FieldDef, value: unknown) => unknown,
): unknown {
  if (field.type !== "component" || field.localized) return value;
  const mapItem = (item: unknown) => {
    if (!isItem(item) || typeof item.id !== "string") return item;
    const component = snapshot.models.find(
      (model) => model.kind === "component" && model.apiId === item.component,
    );
    if (!component) return item;
    const data = { ...item.data };
    for (const inner of component.fields) {
      if (inner.localized) {
        const next = update(item.id, inner, data[inner.apiId]);
        if (next === undefined) delete data[inner.apiId];
        else data[inner.apiId] = next;
      } else if (inner.type === "component" && inner.apiId in data) {
        data[inner.apiId] = mapLocalizedInner(snapshot, inner, data[inner.apiId], update);
      }
    }
    return { ...item, data };
  };
  return Array.isArray(value) ? value.map(mapItem) : mapItem(value);
}

/** The localized inner values `value` (a shared component field's value) holds, by key. */
export function localizedInnerValues(
  snapshot: SchemaSnapshot,
  field: Pick<FieldDef, "type" | "localized">,
  value: unknown,
): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  mapLocalizedInner(snapshot, field, value, (itemId, inner, innerValue) => {
    if (innerValue !== undefined) values[innerValueKey(itemId, inner.apiId)] = innerValue;
    return innerValue;
  });
  return values;
}

/**
 * `data` (a component's API data) without item ids, at any depth: what a preset keeps, so
 * every block made from it gets ids of its own.
 */
export function withoutItemIds(
  snapshot: SchemaSnapshot,
  component: ModelDef,
  data: Record<string, unknown>,
): Record<string, unknown> {
  const result = { ...data };
  for (const field of component.fields) {
    if (field.type !== "component" || !(field.apiId in data)) continue;
    const strip = (item: unknown) => {
      if (!isItem(item)) return item;
      const { id: _id, ...rest } = item;
      const inner = snapshot.models.find(
        (model) => model.kind === "component" && model.apiId === item.component,
      );
      return { ...rest, data: inner ? withoutItemIds(snapshot, inner, item.data) : item.data };
    };
    const value = data[field.apiId];
    result[field.apiId] = Array.isArray(value) ? value.map(strip) : strip(value);
  }
  return result;
}
