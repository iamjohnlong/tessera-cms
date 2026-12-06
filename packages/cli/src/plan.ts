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

const show = (value: unknown) => (value === undefined ? "unset" : JSON.stringify(value));

function changes(patch: Record<string, unknown>, before: Record<string, unknown> | undefined) {
  return Object.entries(patch)
    .map(
      ([key, value]) => `${key} ${show(before?.[key])} → ${value === null ? "unset" : show(value)}`,
    )
    .join(", ");
}

/** One line per op, prefixed `+` (adds), `~` (changes) or `-` (deletes), named by apiId. */
export function describeOp(op: SchemaOp, before: SchemaSnapshot, after: SchemaSnapshot): string {
  const model = (id: string) =>
    before.models.find((m) => m.id === id) ?? after.models.find((m) => m.id === id);
  const modelName = (id: string) => model(id)?.apiId ?? id;
  const fieldOf = (modelId: string, fieldId: string) =>
    model(modelId)?.fields.find((f) => f.id === fieldId) ??
    after.models.find((m) => m.id === modelId)?.fields.find((f) => f.id === fieldId);
  const enumeration = (id: string) =>
    before.enumerations.find((e) => e.id === id) ?? after.enumerations.find((e) => e.id === id);
  switch (op.op) {
    case "createModel":
      return `+ ${op.model.kind} ${op.model.apiId} (${op.model.fields.length} fields)`;
    case "updateModel":
      return `~ model ${modelName(op.modelId)}: ${changes(op.patch, model(op.modelId))}`;
    case "deleteModel":
      return `- model ${modelName(op.modelId)} (deletes its entries)`;
    case "addField":
      return `+ field ${modelName(op.modelId)}.${op.field.apiId} (${op.field.type}${op.field.list ? " list" : ""})`;
    case "updateField": {
      const field = fieldOf(op.modelId, op.fieldId);
      return `~ field ${modelName(op.modelId)}.${field?.apiId ?? op.fieldId}: ${changes(op.patch, field)}`;
    }
    case "deleteField":
      return `- field ${modelName(op.modelId)}.${fieldOf(op.modelId, op.fieldId)?.apiId ?? op.fieldId} (deletes its values)`;
    case "reorderFields":
      return `~ fields of ${modelName(op.modelId)} reordered`;
    case "createEnumeration":
      return `+ enumeration ${op.enumeration.apiId} (${op.enumeration.values.map((v) => v.apiId).join(", ")})`;
    case "updateEnumeration": {
      const current = enumeration(op.enumerationId);
      const { values, ...rest } = op.patch;
      const parts = [
        ...(Object.keys(rest).length > 0 ? [changes(rest, current)] : []),
        ...(values ? [`values ${values.map((v) => v.apiId).join(", ")}`] : []),
      ];
      return `~ enumeration ${current?.apiId ?? op.enumerationId}: ${parts.join(", ")}`;
    }
    case "deleteEnumeration":
      return `- enumeration ${enumeration(op.enumerationId)?.apiId ?? op.enumerationId}`;
  }
}
