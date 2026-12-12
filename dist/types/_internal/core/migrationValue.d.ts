import type { SchemaIssue } from "./applyOps.js";
import type { SchemaOp } from "./ops.js";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/** The ops of a changeset that fill a field, with the model and field they fill after it. */
export declare function migrationFills(next: SchemaSnapshot, ops: readonly SchemaOp[]): {
    opIndex: number;
    model: ModelDef;
    field: FieldDef;
    value: unknown;
}[];
/** What's wrong with the migration values of `ops`, given the schema after them. */
export declare function migrationValueIssues(next: SchemaSnapshot, ops: readonly SchemaOp[]): SchemaIssue[];
