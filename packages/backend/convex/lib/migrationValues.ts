import { migrationFills, type SchemaOp, type SchemaSnapshot } from "@tessera-cms/core";
import { internal } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { checkReferences } from "./entryWrites";
import { fail } from "./errors";

/**
 * Migration values (FS-05): core checks a value fits its field (applyOps); here, that the
 * entries and assets it names exist in the environment, and, once the changeset applies, the
 * job that fills existing entries (convex/fieldMigrations.ts).
 */

/** Fails with INVALID_SCHEMA when a migration value names missing or disallowed entries or assets. */
export async function assertMigrationTargets(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  after: SchemaSnapshot,
  ops: readonly SchemaOp[],
): Promise<void> {
  const issues = [];
  for (const { opIndex, model, field, value } of migrationFills(after, ops)) {
    if (field.type !== "reference" && field.type !== "asset" && field.type !== "richText") continue;
    const errors = await checkReferences(ctx, model, environmentId, { [field.apiId]: value });
    for (const error of errors) {
      issues.push({
        opIndex,
        path: `models.${model.apiId}.fields.${field.apiId}.migrationValue`,
        message: `The migration value doesn't fit the field: ${error.message}`,
      });
    }
  }
  if (issues.length > 0) fail("INVALID_SCHEMA", "The schema change is invalid", issues);
}

/** Schedules the fill of each field a just-applied changeset gave a migration value. */
export async function scheduleMigrationFills(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  after: SchemaSnapshot,
  ops: readonly SchemaOp[],
): Promise<void> {
  for (const { model, field, value } of migrationFills(after, ops)) {
    await ctx.scheduler.runAfter(0, internal.fieldMigrations.fill, {
      environmentId,
      modelId: model.id,
      fieldId: field.id,
      value,
      cursor: null,
    });
  }
}
