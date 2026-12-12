import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/** Names one localized inner value: `cmp_x1y2z3.heading`. */
export declare const innerValueKey: (itemId: string, apiId: string) => string;
/**
 * Whether `field` is a shared component field (not localized) whose items have localized inner
 * fields, at any depth of nested shared component fields.
 */
export declare function hasLocalizedInner(snapshot: SchemaSnapshot, field: Pick<FieldDef, "type" | "localized" | "config">, seen?: Set<string>): boolean;
/**
 * `value` (a shared component field's value) with each localized inner value of its items, at
 * any depth, replaced by what `update` returns for it; `undefined` leaves the value out (the
 * locale has none of its own). Items without an id are left as they are. Values of other
 * fields, and of localized component fields, come back unchanged.
 */
export declare function mapLocalizedInner(snapshot: SchemaSnapshot, field: Pick<FieldDef, "type" | "localized">, value: unknown, update: (itemId: string, inner: FieldDef, value: unknown) => unknown): unknown;
/** The localized inner values `value` (a shared component field's value) holds, by key. */
export declare function localizedInnerValues(snapshot: SchemaSnapshot, field: Pick<FieldDef, "type" | "localized">, value: unknown): Record<string, unknown>;
/**
 * `data` (a component's API data) without item ids, at any depth: what a preset keeps, so
 * every block made from it gets ids of its own.
 */
export declare function withoutItemIds(snapshot: SchemaSnapshot, component: ModelDef, data: Record<string, unknown>): Record<string, unknown>;
