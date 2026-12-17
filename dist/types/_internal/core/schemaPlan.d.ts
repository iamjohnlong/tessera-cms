import type { SchemaOp } from "./ops.js";
import type { SchemaSnapshot } from "./schemaTypes.js";
export interface Plan {
    ops: SchemaOp[];
    /** The ops that delete or move content; applying them needs confirmation. */
    destructive: SchemaOp[];
}
/**
 * The ops that turn the live schema into the config's, checked the way the server checks them:
 * an invalid result throws applyOps' SchemaError before anything is sent. `migrationValues` (by
 * field id, FS-05) ride on the ops that add a required field or make one required.
 */
export declare function planSchema(current: SchemaSnapshot, desired: SchemaSnapshot, migrationValues?: Readonly<Record<string, unknown>>): Plan;
