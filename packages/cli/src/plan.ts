import {
  applyOps,
  diffSchemas,
  isDestructiveOp,
  type SchemaOp,
  type SchemaSnapshot,
} from "@tessera/core";

export interface Plan {
  ops: SchemaOp[];
  /** The ops that delete or move content; applying them needs confirmation. */
  destructive: SchemaOp[];
}

/**
 * The ops that turn the live schema into the config's, checked the way the server checks them:
 * an invalid result throws core's SchemaError before anything is sent.
 */
export function planSchema(current: SchemaSnapshot, desired: SchemaSnapshot): Plan {
  const ops = diffSchemas(current, desired);
  applyOps(current, ops);
  return { ops, destructive: ops.filter((op) => isDestructiveOp(op, current)) };
}
