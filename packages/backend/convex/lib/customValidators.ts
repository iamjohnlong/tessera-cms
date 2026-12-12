import type { SchemaSnapshot } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { fail } from "./errors";

/**
 * Custom validators (FS-07, docs/CUSTOM-VALIDATORS.md): TypeScript functions stored per
 * environment and named by fields' `validations.custom`. lib/validatorRuns.ts runs them in the
 * sandbox (lib/sandbox.ts); this module only reads them, so the schema's checks can use it
 * without loading the sandbox.
 */

/** At most this many validators per environment. */
export const MAX_VALIDATORS = 100;

export async function loadValidators(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
): Promise<Doc<"customValidators">[]> {
  return await ctx.db
    .query("customValidators")
    .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
    .take(MAX_VALIDATORS);
}

export async function getValidator(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
  validatorId: string,
): Promise<Doc<"customValidators"> | null> {
  return await ctx.db
    .query("customValidators")
    .withIndex("by_env_validator", (q) =>
      q.eq("environmentId", environmentId).eq("validatorId", validatorId),
    )
    .unique();
}

/**
 * Fails with INVALID_SCHEMA when a field of `snapshot` names a validator the environment
 * doesn't have (a changeset can't point at one that isn't there).
 */
export async function assertValidatorsExist(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
  snapshot: SchemaSnapshot,
): Promise<void> {
  const named = snapshot.models.flatMap((model) =>
    model.fields.flatMap((field) =>
      (field.validations?.custom ?? []).map((id) => ({ model, field, id })),
    ),
  );
  if (named.length === 0) return;
  const known = new Set((await loadValidators(ctx, environmentId)).map((row) => row.validatorId));
  const issues = named
    .filter(({ id }) => !known.has(id))
    .map(({ model, field, id }) => ({
      opIndex: -1,
      path: `models.${model.apiId}.fields.${field.apiId}`,
      message: `No custom validator ${id} in this environment`,
    }));
  if (issues.length > 0) fail("INVALID_SCHEMA", "The schema change is invalid", issues);
}

/** The fields (`Model.field`) whose validations name `validatorId`. */
export function fieldsUsing(snapshot: SchemaSnapshot, validatorId: string): string[] {
  return snapshot.models.flatMap((model) =>
    model.fields
      .filter((field) => field.validations?.custom?.includes(validatorId))
      .map((field) => `${model.apiId}.${field.apiId}`),
  );
}
