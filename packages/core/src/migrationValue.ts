import type { SchemaIssue } from "./applyOps";
import type { SchemaOp } from "./ops";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";
import { isMissingValue, validateEntryData } from "./validateEntry";

/**
 * Migration values (FS-05): an `addField` or `updateField` op that leaves a field required can
 * carry `migrationValue`, which fills the field in existing entries that have no value, in every
 * stage and locale where it's missing (a batched job after the changeset applies). The value is
 * checked here like an entry's value of the field; whether references and assets exist is the
 * backend's check.
 */

/** Types a migration value can't be given: whole structures, or nothing stored. */
const NOT_FILLABLE: Partial<Record<FieldDef["type"], string>> = {
  component: "a component field's items",
  remote: "a remote field, which stores nothing",
};

/** The ops of a changeset that fill a field, with the model and field they fill after it. */
export function migrationFills(
  next: SchemaSnapshot,
  ops: readonly SchemaOp[],
): { opIndex: number; model: ModelDef; field: FieldDef; value: unknown }[] {
  return ops.flatMap((op, opIndex) => {
    if ((op.op !== "addField" && op.op !== "updateField") || op.migrationValue === undefined) {
      return [];
    }
    const fieldId = op.op === "addField" ? op.field.id : op.fieldId;
    const model = next.models.find((candidate) => candidate.id === op.modelId);
    const field = model?.fields.find((candidate) => candidate.id === fieldId);
    return model && field ? [{ opIndex, model, field, value: op.migrationValue }] : [];
  });
}

/** What's wrong with the migration values of `ops`, given the schema after them. */
export function migrationValueIssues(
  next: SchemaSnapshot,
  ops: readonly SchemaOp[],
): SchemaIssue[] {
  const issues: SchemaIssue[] = [];
  for (const { opIndex, model, field, value } of migrationFills(next, ops)) {
    const path = `models.${model.apiId}.fields.${field.apiId}.migrationValue`;
    const push = (message: string) => issues.push({ opIndex, path, message });
    if (!field.required) {
      push(
        "A migration value fills existing entries when a field becomes required; make it required",
      );
    }
    if (model.kind === "component") {
      push(
        "Fields of components can't take a migration value: their items live inside other entries",
      );
      continue;
    }
    const unfillable = NOT_FILLABLE[field.type];
    if (unfillable) {
      push(`A migration value can't fill ${unfillable}`);
      continue;
    }
    if (isMissingValue(value)) {
      push("A migration value can't be empty");
      continue;
    }
    const result = validateEntryData(model, next, { [field.apiId]: value }, { mode: "draft" });
    if (result.ok) continue;
    for (const error of result.errors) {
      push(`The migration value doesn't fit the field: ${error.message}`);
    }
  }
  return issues;
}
