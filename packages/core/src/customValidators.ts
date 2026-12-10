import { fieldConditionStates } from "./conditions";
import { type ApiData, isComponentValue } from "./entryData";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";
import { isMissingValue } from "./validateEntry";

/**
 * Custom validators (FS-07, docs/CUSTOM-VALIDATORS.md): which values of an entry they check,
 * and what their verdicts mean. The backend runs them in its sandbox (lib/sandbox.ts).
 */

/** A value a field's custom validators check. */
export interface CustomValidationTarget {
  /** The value's path in the entry, as validation errors name it (`blocks[2].title`). */
  path: string;
  field: FieldDef;
  /** The whole value of the field: a list field's validators get the list. */
  value: unknown;
}

/** Whether `model`, or a component it can hold, has a field with custom validators. */
export function usesCustomValidators(model: ModelDef, snapshot: SchemaSnapshot): boolean {
  const seen: Partial<Record<string, true>> = {};
  const visit = (current: ModelDef): boolean => {
    if (seen[current.id]) return false;
    seen[current.id] = true;
    return current.fields.some(
      (field) =>
        (field.validations?.custom?.length ?? 0) > 0 ||
        (field.type === "component" &&
          (field.config?.allowedComponentIds ?? []).some((id) => {
            const component = snapshot.models.find((candidate) => candidate.id === id);
            return component !== undefined && visit(component);
          })),
    );
  };
  return visit(model);
}

/**
 * The values of `data` (API data of `model`, keyed by apiId) that have custom validators to
 * pass, inside components too. Missing values (absent, null, "", []) are left to `required`, and
 * fields a `showWhen` hides aren't checked, as with the built-in validations.
 */
export function customValidationTargets(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: ApiData,
  prefix = "",
): CustomValidationTarget[] {
  const targets: CustomValidationTarget[] = [];
  const states = fieldConditionStates(model, data);
  for (const field of model.fields) {
    const value = data[field.apiId];
    if (isMissingValue(value) || states[field.apiId]?.visible === false) continue;
    const path = `${prefix}${field.apiId}`;
    if ((field.validations?.custom?.length ?? 0) > 0) targets.push({ path, field, value });
    if (field.type !== "component") continue;
    const items = field.list && Array.isArray(value) ? value : [value];
    items.forEach((item, index) => {
      if (!isComponentValue(item)) return;
      const component = snapshot.models.find(
        (candidate) => candidate.kind === "component" && candidate.apiId === item.component,
      );
      if (!component) return;
      const itemPath = field.list ? `${path}[${index}].` : `${path}.`;
      targets.push(...customValidationTargets(component, snapshot, item.data, itemPath));
    });
  }
  return targets;
}

/** At most this many problems are kept from one verdict, each message at most this long. */
const MAX_VERDICT_ISSUES = 50;
const MAX_MESSAGE_LENGTH = 500;

/**
 * What a validator's verdict on the value at `path` says is wrong: `true` (or nothing) passes;
 * a string is the message; `false` fails with a generic one; a list of `{ path, message }`
 * names problems inside the value (`path` relative to it: `"[0]"`, `"title"`, or `""` for the
 * value itself). Anything else is the validator's own mistake, reported as `{ invalid }`.
 */
export function verdictIssues(
  verdict: unknown,
  path: string,
  validatorName: string,
): { path: string; message: string }[] | { invalid: string } {
  const message = (text: string) => text.slice(0, MAX_MESSAGE_LENGTH);
  if (verdict === true || verdict === null) return [];
  if (verdict === false) return [{ path, message: `Doesn't pass “${validatorName}”` }];
  if (typeof verdict === "string") {
    return [{ path, message: message(verdict || `Doesn't pass “${validatorName}”`) }];
  }
  if (!Array.isArray(verdict)) {
    return { invalid: "validate must return true, a message, or a list of { path, message }" };
  }
  const issues: { path: string; message: string }[] = [];
  for (const item of verdict.slice(0, MAX_VERDICT_ISSUES)) {
    if (
      typeof item !== "object" ||
      item === null ||
      !("message" in item) ||
      typeof item.message !== "string" ||
      ("path" in item && item.path !== undefined && typeof item.path !== "string")
    ) {
      return { invalid: "Each problem validate lists needs a message (and a path, if any)" };
    }
    const inner = "path" in item && typeof item.path === "string" ? item.path : "";
    const full =
      inner === "" ? path : inner.startsWith("[") ? `${path}${inner}` : `${path}.${inner}`;
    issues.push({
      path: full,
      message: message(item.message || `Doesn't pass “${validatorName}”`),
    });
  }
  return issues;
}
