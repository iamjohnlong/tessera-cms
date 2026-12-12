import {
  type ApiData,
  customValidationTargets,
  type EntryIssue,
  type ModelDef,
  type SchemaSnapshot,
  usesCustomValidators,
  type ValidationMode,
  verdictIssues,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { loadValidators } from "./customValidators";
import { Sandbox, type SandboxOutcome } from "./sandbox";

/**
 * Runs custom validators (FS-07, docs/CUSTOM-VALIDATORS.md) in the sandbox (lib/sandbox.ts),
 * inside the write's own transaction. lib/entryWrites.ts calls `customValidationIssues` on every
 * save (validators that run on drafts) and publish (those that run on publish; the problems join
 * the others in lib/publishIssues.ts).
 */

/** What a validator gets as its second argument. */
export interface ValidatorContext {
  /** The whole entry as the API returns it (in `locale`), by field apiId. */
  entry: ApiData;
  field: { apiId: string; displayName: string; type: string; list: boolean; path: string };
  model: string;
  locale: string;
  mode: ValidationMode;
}

/** A run's outcome as problems: none when it passes. */
export function outcomeIssues(
  outcome: SandboxOutcome,
  path: string,
  validator: Pick<Doc<"customValidators">, "name">,
): EntryIssue[] {
  if (outcome.ok) {
    const verdict = verdictIssues(outcome.result, path, validator.name);
    if (!("invalid" in verdict)) {
      return verdict.map((issue) => ({ ...issue, code: "custom" }));
    }
    return [{ path, code: "custom", message: `“${validator.name}” failed: ${verdict.invalid}` }];
  }
  const reason =
    outcome.failure === "timeout"
      ? "it took too long"
      : outcome.failure === "memory"
        ? "it used too much memory"
        : outcome.message;
  return [{ path, code: "custom", message: `“${validator.name}” couldn't check this: ${reason}` }];
}

/**
 * The problems the custom validators that run in `mode` find in `data` (one locale's API data
 * of `model`): `[]` without any to run. One sandbox serves the whole entry, so its CPU budget
 * bounds the write.
 */
export async function customValidationIssues(
  ctx: QueryCtx | MutationCtx,
  args: {
    environmentId: Id<"environments">;
    model: ModelDef;
    snapshot: SchemaSnapshot;
    data: ApiData;
    locale: string;
    mode: ValidationMode;
  },
): Promise<EntryIssue[]> {
  const { model, snapshot, data, locale, mode } = args;
  if (!usesCustomValidators(model, snapshot)) return [];
  const targets = customValidationTargets(model, snapshot, data);
  if (targets.length === 0) return [];
  const validators = new Map(
    (await loadValidators(ctx, args.environmentId)).map((row) => [row.validatorId, row]),
  );
  const issues: EntryIssue[] = [];
  const sandbox = await Sandbox.create();
  try {
    for (const { path, field, value } of targets) {
      for (const validatorId of field.validations?.custom ?? []) {
        const validator = validators.get(validatorId);
        if (!validator) {
          issues.push({ path, code: "custom", message: `Validator ${validatorId} doesn't exist` });
          continue;
        }
        if (!(mode === "draft" ? validator.runOn.draft : validator.runOn.publish)) continue;
        const context: ValidatorContext = {
          entry: data,
          field: {
            apiId: field.apiId,
            displayName: field.displayName,
            type: field.type,
            list: field.list,
            path,
          },
          model: model.apiId,
          locale,
          mode,
        };
        issues.push(
          ...outcomeIssues(sandbox.run(validator.code, { value, context }), path, validator),
        );
      }
    }
  } finally {
    sandbox.dispose();
  }
  return issues;
}
