import type { SchemaOp } from "./ops";
import type { SchemaSnapshot } from "./schemaTypes";

const show = (value: unknown) => (value === undefined ? "unset" : JSON.stringify(value));

function changes(patch: Record<string, unknown>, before: Record<string, unknown> | undefined) {
  return Object.entries(patch)
    .map(
      ([key, value]) => `${key} ${show(before?.[key])} → ${value === null ? "unset" : show(value)}`,
    )
    .join(", ");
}

/** ` (fills empty entries with "x")` for an op with a migration value (FS-05). */
const fills = (value: unknown) =>
  value === undefined ? "" : ` (fills empty entries with ${JSON.stringify(value)})`;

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
    // Migration values (FS-05): existing entries without a value get it.
    case "addField": {
      // Two-way references (inverse.ts): an inverse field names the field that stores the links.
      const inverseOf = op.field.config?.inverseOf;
      const owner = inverseOf
        ? `, inverse of ${modelName(inverseOf.modelId)}.${fieldOf(inverseOf.modelId, inverseOf.fieldId)?.apiId ?? inverseOf.fieldId}`
        : "";
      return `+ field ${modelName(op.modelId)}.${op.field.apiId} (${op.field.type}${op.field.list ? " list" : ""}${owner})${fills(op.migrationValue)}`;
    }
    case "updateField": {
      const field = fieldOf(op.modelId, op.fieldId);
      return `~ field ${modelName(op.modelId)}.${field?.apiId ?? op.fieldId}: ${changes(op.patch, field)}${fills(op.migrationValue)}`;
    }
    case "deleteField": {
      const field = fieldOf(op.modelId, op.fieldId);
      const effect = field?.config?.inverseOf
        ? "an inverse field: the links stay on the owning field"
        : "deletes its values";
      return `- field ${modelName(op.modelId)}.${field?.apiId ?? op.fieldId} (${effect})`;
    }
    case "reorderFields":
      return `~ fields of ${modelName(op.modelId)} reordered`;
    case "createGroup":
      return `+ ${op.group.kind} group ${modelName(op.modelId)}.${op.group.apiId}`;
    case "updateGroup":
    case "deleteGroup": {
      const group = [...before.models, ...after.models]
        .filter((m) => m.id === op.modelId)
        .flatMap((m) => m.groups ?? [])
        .find((g) => g.id === op.groupId);
      const name = `${modelName(op.modelId)}.${group?.apiId ?? op.groupId}`;
      return op.op === "updateGroup"
        ? `~ group ${name}: ${changes(op.patch, group)}`
        : `- group ${name} (ungroups its fields)`;
    }
    case "reorderGroups":
      return `~ groups of ${modelName(op.modelId)} reordered`;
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
    case "createTaxonomy":
      return `+ taxonomy ${op.taxonomy.apiId}`;
    case "updateTaxonomy": {
      const current = [...(before.taxonomies ?? []), ...(after.taxonomies ?? [])].find(
        (t) => t.id === op.taxonomyId,
      );
      return `~ taxonomy ${current?.apiId ?? op.taxonomyId}: ${changes(op.patch, current)}`;
    }
    case "deleteTaxonomy": {
      const current = before.taxonomies?.find((t) => t.id === op.taxonomyId);
      return `- taxonomy ${current?.apiId ?? op.taxonomyId} (deletes its terms)`;
    }
  }
}
