import type { SchemaOp } from "./ops.js";
import type { SchemaSnapshot } from "./schemaTypes.js";
/** One line per op, prefixed `+` (adds), `~` (changes) or `-` (deletes), named by apiId. */
export declare function describeOp(op: SchemaOp, before: SchemaSnapshot, after: SchemaSnapshot): string;
