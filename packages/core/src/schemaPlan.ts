import { applyOps, isDestructiveOp } from "./applyOps";
import { diffSchemas } from "./diff";
import type { SchemaOp } from "./ops";
import type { SchemaSnapshot } from "./schemaTypes";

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
export function planSchema(
  current: SchemaSnapshot,
  desired: SchemaSnapshot,
  migrationValues: Readonly<Record<string, unknown>> = {},
): Plan {
  const ops = diffSchemas(current, desired).map((op): SchemaOp => {
    if (op.op === "addField" && op.field.required) {
      const value = migrationValues[op.field.id];
      return value === undefined ? op : { ...op, migrationValue: value };
    }
    if (op.op === "updateField" && op.patch.required === true) {
      const value = migrationValues[op.fieldId];
      return value === undefined ? op : { ...op, migrationValue: value };
    }
    return op;
  });
  applyOps(current, ops);
  return { ops, destructive: ops.filter((op) => isDestructiveOp(op, current)) };
}
