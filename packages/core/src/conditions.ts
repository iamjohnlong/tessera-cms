import type { Infer } from "convex/values";
import type { FieldType } from "./fieldTypes";
import type {
  EnumerationDef,
  FieldDef,
  fieldConditionRuleV,
  fieldConditionV,
  ModelDef,
  SchemaSnapshot,
} from "./schemaTypes";
import { isMissingValue } from "./validateEntry";

/**
 * Conditional fields (MOD-14): a field's `config.showWhen` decides whether the editor shows it,
 * and `config.requiredWhen` whether it must have a value to publish. Rules name other fields of
 * the same model (inside a component: its sibling fields) by id. Conditions are a Studio and
 * validation concern: the content APIs return values as stored, shown or not.
 */

export type FieldCondition = Infer<typeof fieldConditionV>;
export type FieldConditionRule = Infer<typeof fieldConditionRuleV>;

/** The two conditions a field can have, as config keys. */
export const CONDITION_KEYS = ["showWhen", "requiredWhen"] as const;
export type ConditionKey = (typeof CONDITION_KEYS)[number];

/**
 * Types `eq`, `not` and `in` can compare, with the JS type their values have. Other types (rich
 * text, references, components, JSON…) only take `isEmpty` and `isNotEmpty`.
 */
export const COMPARABLE_CONDITION_TYPES: Partial<
  Record<FieldType, "string" | "number" | "boolean">
> = {
  string: "string",
  text: "string",
  markdown: "string",
  code: "string",
  slug: "string",
  email: "string",
  url: "string",
  color: "string",
  date: "string",
  datetime: "string",
  enum: "string",
  taxonomy: "string",
  int: "number",
  float: "number",
  boolean: "boolean",
};

/** Whether a field shows in the editor, and whether it must have a value to publish. */
export interface FieldConditionState {
  visible: boolean;
  required: boolean;
}

/** The ids of the fields a field's conditions read. */
export function conditionFieldIds(field: FieldDef): string[] {
  return CONDITION_KEYS.flatMap((key) => field.config?.[key]?.rules ?? []).map(
    (rule) => rule.fieldId,
  );
}

const contains = (value: unknown, expected: unknown) =>
  Array.isArray(value) ? value.some((item) => item === expected) : value === expected;

/** Whether one rule holds for `value`, the other field's API value (a list: its items). */
export function ruleHolds(rule: FieldConditionRule, value: unknown): boolean {
  switch (rule.op) {
    case "eq":
      return contains(value, rule.value);
    case "not":
      return !contains(value, rule.value);
    case "in":
      return Array.isArray(rule.value) && rule.value.some((expected) => contains(value, expected));
    case "isEmpty":
      return isMissingValue(value);
    case "isNotEmpty":
      return !isMissingValue(value);
  }
}

/**
 * Each field's state for `data` (API data of `model`, keyed by apiId). A field without
 * `showWhen` is visible; a rule on a hidden field reads it as empty, so hiding cascades. Hidden
 * fields keep their values but aren't validated or required.
 */
export function fieldConditionStates(
  model: ModelDef,
  data: Readonly<Record<string, unknown>>,
): Record<string, FieldConditionState> {
  const byId = new Map(model.fields.map((field) => [field.id, field]));
  const visible = new Map<string, boolean>();
  const visiting = new Set<string>();

  const holds = (condition: FieldCondition): boolean => {
    const results = condition.rules.map((rule) => {
      const other = byId.get(rule.fieldId);
      const value = other && isVisible(other) ? data[other.apiId] : undefined;
      return ruleHolds(rule, value);
    });
    return condition.match === "any" ? results.some(Boolean) : results.every(Boolean);
  };
  const isVisible = (field: FieldDef): boolean => {
    const known = visible.get(field.id);
    if (known !== undefined) return known;
    const condition = field.config?.showWhen;
    // A cycle can't pass `applyOps`; should one slip through, the field stays visible.
    if (!condition || visiting.has(field.id)) return true;
    visiting.add(field.id);
    const result = holds(condition);
    visiting.delete(field.id);
    visible.set(field.id, result);
    return result;
  };

  const states: Record<string, FieldConditionState> = {};
  for (const field of model.fields) {
    const shown = isVisible(field);
    const requiredWhen = field.config?.requiredWhen;
    states[field.apiId] = {
      visible: shown,
      required: shown && (field.required || (requiredWhen !== undefined && holds(requiredWhen))),
    };
  }
  return states;
}

/** A condition's problems: missing fields, the field itself, operators or values that don't fit. */
export function checkFieldConditions(
  model: ModelDef,
  enumerationsById: ReadonlyMap<string, EnumerationDef>,
  modelPath: string,
): { path: string; message: string }[] {
  const issues: { path: string; message: string }[] = [];
  const byId = new Map(model.fields.map((field) => [field.id, field]));
  for (const field of model.fields) {
    for (const key of CONDITION_KEYS) {
      const condition = field.config?.[key];
      if (!condition) continue;
      const path = `${modelPath}.fields.${field.apiId}.config.${key}`;
      const push = (message: string) => issues.push({ path, message });
      if (condition.rules.length === 0) push("A condition needs at least one rule");
      for (const rule of condition.rules) {
        const other = byId.get(rule.fieldId);
        if (rule.fieldId === field.id) {
          push(`"${field.apiId}" can't depend on itself`);
          continue;
        }
        if (!other) {
          push(`Field "${rule.fieldId}" doesn't exist in "${model.apiId}"`);
          continue;
        }
        if (rule.op === "isEmpty" || rule.op === "isNotEmpty") {
          if (rule.value !== undefined) push(`"${rule.op}" takes no value`);
          continue;
        }
        const kind = COMPARABLE_CONDITION_TYPES[other.type];
        if (!kind) {
          push(
            `"${rule.op}" can't compare ${other.type} field "${other.apiId}"; use isEmpty or isNotEmpty`,
          );
          continue;
        }
        const values: unknown[] =
          rule.op === "in" ? (Array.isArray(rule.value) ? rule.value : []) : [rule.value];
        if (rule.op === "in" && values.length === 0) {
          push(`"in" needs a list of values for "${other.apiId}"`);
          continue;
        }
        if (values.some((value) => typeof value !== kind)) {
          push(`"${other.apiId}" is compared with a ${kind} value`);
          continue;
        }
        if (other.type === "enum") {
          const enumeration = enumerationsById.get(other.config?.enumerationId ?? "");
          for (const value of values) {
            if (enumeration && !enumeration.values.some((option) => option.apiId === value)) {
              push(`"${String(value)}" isn't a value of enumeration "${enumeration.apiId}"`);
            }
          }
        }
      }
    }
  }
  return [...issues, ...conditionCycles(model, modelPath)];
}

/** Conditions that depend on each other in a loop, as issues naming the loop. */
function conditionCycles(model: ModelDef, modelPath: string) {
  const byId = new Map(model.fields.map((field) => [field.id, field]));
  const issues: { path: string; message: string }[] = [];
  const done = new Set<string>();
  const stack: string[] = [];
  const visit = (id: string) => {
    if (done.has(id)) return;
    const at = stack.indexOf(id);
    if (at !== -1) {
      const loop = [...stack.slice(at), id].map((fieldId) => byId.get(fieldId)?.apiId ?? fieldId);
      issues.push({
        path: `${modelPath}.fields.${loop[0]}.config`,
        message: `Conditions depend on each other in a loop: ${loop.join(" → ")}`,
      });
      return;
    }
    const field = byId.get(id);
    if (!field) return;
    stack.push(id);
    for (const next of conditionFieldIds(field)) {
      if (next !== id) visit(next);
    }
    stack.pop();
    done.add(id);
  };
  for (const field of model.fields) visit(field.id);
  return issues;
}

/** After `fieldId` is deleted: its rules go, and so does a condition left without rules. */
export function pruneConditions(model: ModelDef, fieldId: string): void {
  for (const field of model.fields) {
    const config = field.config;
    if (!config) continue;
    for (const key of CONDITION_KEYS) {
      const condition = config[key];
      if (!condition?.rules.some((rule) => rule.fieldId === fieldId)) continue;
      const rules = condition.rules.filter((rule) => rule.fieldId !== fieldId);
      if (rules.length > 0) config[key] = { ...condition, rules };
      else delete config[key];
    }
  }
}

/**
 * After an enumeration's values are renamed (same value id, new apiId), conditions on its enum
 * fields compare with the new apiIds.
 */
export function renameConditionValues(
  snapshot: SchemaSnapshot,
  enumerationId: string,
  renamed: ReadonlyMap<string, string>,
): void {
  if (renamed.size === 0) return;
  const rename = (value: unknown) =>
    typeof value === "string" ? (renamed.get(value) ?? value) : value;
  for (const model of snapshot.models) {
    const enumFields = new Set(
      model.fields
        .filter((field) => field.type === "enum" && field.config?.enumerationId === enumerationId)
        .map((field) => field.id),
    );
    if (enumFields.size === 0) continue;
    for (const field of model.fields) {
      for (const key of CONDITION_KEYS) {
        const condition = field.config?.[key];
        if (!condition) continue;
        for (const rule of condition.rules) {
          if (!enumFields.has(rule.fieldId) || rule.value === undefined) continue;
          rule.value = Array.isArray(rule.value) ? rule.value.map(rename) : rename(rule.value);
        }
      }
    }
  }
}
