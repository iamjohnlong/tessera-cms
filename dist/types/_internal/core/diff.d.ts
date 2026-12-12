import type { SchemaOp } from "./ops.js";
import type { SchemaSnapshot } from "./schemaTypes.js";
/**
 * Ops that turn `from` into `to`. Models, fields and enumerations are matched by id, so an
 * apiId change is a rename, not a delete + add. Invariant: `applyOps(from, diffSchemas(from, to))`
 * equals `to`, field order included (model and enumeration order is not significant).
 */
export declare function diffSchemas(from: SchemaSnapshot, to: SchemaSnapshot): SchemaOp[];
/** Structural equality for plain JSON-like values; properties set to `undefined` count as absent. */
export declare function isDeepEqual(a: unknown, b: unknown): boolean;
