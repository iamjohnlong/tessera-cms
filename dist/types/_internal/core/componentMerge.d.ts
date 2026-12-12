import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
export interface ComponentMerge {
    value: unknown;
    /**
     * Where both sides changed the same thing and the saver's change won, as paths naming items
     * by id: `blocks` (the list's order, or a single block replaced on both sides),
     * `blocks[id=cmp_x]` (an item removed on one side and changed on the other, or its
     * component changed), `blocks[id=cmp_x].heading` (an inner value).
     */
    conflicts: string[];
}
/** Merges one component field's value three ways (see the top of this file). */
export declare function mergeComponentValue(args: {
    snapshot: SchemaSnapshot;
    field: Pick<FieldDef, "apiId" | "list">;
    base: unknown;
    mine: unknown;
    theirs: unknown;
}): ComponentMerge;
/**
 * A draft save's data (API data by apiId) with each component field that has a base in
 * `bases` merged three ways onto `current` (the locale's own view of the stored draft). Fields
 * without a base, and other fields, are left as sent: they replace what's stored.
 */
export declare function mergeComponentEdits(model: ModelDef, snapshot: SchemaSnapshot, args: {
    data: Record<string, unknown>;
    bases: Record<string, unknown>;
    current: Record<string, unknown>;
}): {
    data: Record<string, unknown>;
    conflicts: string[];
};
