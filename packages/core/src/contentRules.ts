import { type Infer, v } from "convex/values";
import { isDeepEqual } from "./diff";
import type { Permission } from "./permissions";

/**
 * Content permissions (SEC-03) and field access (SEC-04) of custom roles.
 *
 * A role's base permissions (`content:*`) are the ceiling. Content rules narrow them per action:
 * when a role has at least one rule naming an action, the action is allowed only where one of
 * those rules matches (its models, locales, stages, environments and `where` condition). An
 * action no rule names is governed by the base permission alone, as before. Rules never grant
 * anything the base permissions don't.
 *
 * Field access marks single fields of a model `hidden` (never read, never written) or
 * `readOnly` (read, never written). System roles have neither.
 */

export const CONTENT_ACTIONS = [
  "read",
  "readVersions",
  "create",
  "update",
  "delete",
  "publish",
  "unpublish",
  "transition",
  "comment",
] as const;

export type ContentAction = (typeof CONTENT_ACTIONS)[number];

/** What each action is called in the Studio, and the base permission that caps it. */
export const CONTENT_ACTION_INFO: Record<ContentAction, { label: string; permission: Permission }> =
  {
    read: { label: "Read", permission: "content:read" },
    readVersions: { label: "Read versions", permission: "content:read" },
    create: { label: "Create", permission: "content:create" },
    update: { label: "Update", permission: "content:update" },
    delete: { label: "Delete", permission: "content:delete" },
    publish: { label: "Publish", permission: "content:publish" },
    unpublish: { label: "Unpublish", permission: "content:publish" },
    transition: { label: "Move in workflow", permission: "content:update" },
    comment: { label: "Comment", permission: "content:read" },
  };

/**
 * Actions a rule's `stages` limit: the stage read, or published to or unpublished from. The
 * others act on the draft, so `stages` doesn't apply to them.
 */
export const STAGED_ACTIONS: Partial<Record<ContentAction, true>> = {
  read: true,
  readVersions: true,
  publish: true,
  unpublish: true,
};

export const CONDITION_OPS = ["eq", "not", "in"] as const;
export type ConditionOp = (typeof CONDITION_OPS)[number];

/** Field types a condition can test. */
export const CONDITION_FIELD_TYPES = [
  "string",
  "slug",
  "email",
  "url",
  "int",
  "float",
  "boolean",
  "date",
  "datetime",
  "enum",
  "reference",
] as const;

export const contentActionV = v.union(...CONTENT_ACTIONS.map((action) => v.literal(action)));

/**
 * One test of an entry's field (by stable field id) in the locale acted on. `eq` and `not`
 * compare with `value`; `in` takes a list. On lists and references, `eq` and `in` match when
 * any item matches (Hygraph's `_some`), and `not` when none does. Enum values are apiIds,
 * references entry ids.
 */
export const contentConditionV = v.object({
  fieldId: v.string(),
  op: v.union(...CONDITION_OPS.map((op) => v.literal(op))),
  value: v.any(),
});

export const contentRuleV = v.object({
  actions: v.array(contentActionV),
  /** Stable model ids; absent: every model. A rule with `where` names exactly one model. */
  modelIds: v.optional(v.array(v.string())),
  /** Locale codes; absent: every locale. */
  locales: v.optional(v.array(v.string())),
  /** Stage apiIds, for STAGED_ACTIONS; absent: every stage. */
  stages: v.optional(v.array(v.string())),
  /** Environment apiIds; absent: every environment. */
  environments: v.optional(v.array(v.string())),
  /** Every condition must hold; absent or empty: no condition. */
  where: v.optional(v.array(contentConditionV)),
});

export const FIELD_ACCESS_LEVELS = ["hidden", "readOnly"] as const;
export type FieldAccessLevel = (typeof FIELD_ACCESS_LEVELS)[number];

export const fieldAccessV = v.object({
  modelId: v.string(),
  fieldId: v.string(),
  access: v.union(v.literal("hidden"), v.literal("readOnly")),
});

export type ContentCondition = Infer<typeof contentConditionV>;
export type ContentRule = Infer<typeof contentRuleV>;
export type FieldAccess = Infer<typeof fieldAccessV>;

export const MAX_CONTENT_RULES = 50;
export const MAX_RULE_CONDITIONS = 10;
export const MAX_FIELD_ACCESS = 500;

/** What a principal is limited to; null everywhere means "not limited". */
export interface ContentRestrictions {
  rules: readonly ContentRule[];
  fieldAccess: readonly FieldAccess[];
}

/** One action on content, as the rules see it. */
export interface ContentTarget {
  action: ContentAction;
  modelId: string;
  /** The environment's apiId. */
  environment: string;
  locale?: string | undefined;
  stage?: string | undefined;
  /** The entry's value of a field (by id) in the locale; absent when the data isn't known. */
  value?: ((fieldId: string) => unknown) | undefined;
}

function conditionHolds(condition: ContentCondition, actual: unknown): boolean {
  const items = Array.isArray(actual) ? actual : [actual];
  const equals = (expected: unknown) => items.some((item) => isDeepEqual(item ?? null, expected));
  switch (condition.op) {
    case "eq":
      return equals(condition.value);
    case "not":
      return !equals(condition.value);
    case "in":
      return Array.isArray(condition.value) && condition.value.some(equals);
  }
}

const within = (limit: readonly string[] | undefined, value: string | undefined) =>
  !limit || (value !== undefined && limit.includes(value));

/** Whether `rule` covers `target`: its scope includes it and its conditions hold. */
export function ruleMatches(rule: ContentRule, target: ContentTarget): boolean {
  if (!rule.actions.includes(target.action)) return false;
  if (!within(rule.modelIds, target.modelId)) return false;
  if (!within(rule.environments, target.environment)) return false;
  if (!within(rule.locales, target.locale)) return false;
  if (STAGED_ACTIONS[target.action] && !within(rule.stages, target.stage)) return false;
  const where = rule.where ?? [];
  if (where.length === 0) return true;
  // Conditions can't be checked without the data: fail closed.
  const { value } = target;
  if (!value) return false;
  return where.every((condition) => conditionHolds(condition, value(condition.fieldId)));
}

/**
 * Whether the rules allow `target`. The base permission has been checked already; no rule
 * naming the action leaves it as the base permission says.
 */
export function rulesAllow(rules: readonly ContentRule[], target: ContentTarget): boolean {
  const relevant = rules.filter((rule) => rule.actions.includes(target.action));
  return relevant.length === 0 || relevant.some((rule) => ruleMatches(rule, target));
}

/** A field's access level, or undefined when it's readable and writable. */
export function fieldAccessOf(
  fieldAccess: readonly FieldAccess[],
  modelId: string,
  fieldId: string,
): FieldAccessLevel | undefined {
  return fieldAccess.find((entry) => entry.modelId === modelId && entry.fieldId === fieldId)
    ?.access;
}

/** `inner` limits no less than `outer` (absent means "everything"). */
const narrower = (inner: readonly string[] | undefined, outer: readonly string[] | undefined) =>
  !outer || inner?.every((item) => outer.includes(item)) === true;

/** `inner` covers no more than `outer` for `action`: same or narrower scope, more conditions. */
function ruleWithin(inner: ContentRule, outer: ContentRule, action: ContentAction): boolean {
  return (
    outer.actions.includes(action) &&
    narrower(inner.modelIds, outer.modelIds) &&
    narrower(inner.locales, outer.locales) &&
    narrower(inner.environments, outer.environments) &&
    (!STAGED_ACTIONS[action] || narrower(inner.stages, outer.stages)) &&
    (outer.where ?? []).every((condition) =>
      (inner.where ?? []).some((candidate) => isDeepEqual(candidate, condition)),
    )
  );
}

/**
 * Why `inner` (a role with `permissions`) would let its holders do more than `outer` lets its
 * holder; empty when it wouldn't. `outer` null means unrestricted. A role is no broader when,
 * for every action its permissions allow that `outer` has rules for, it has rules too and each
 * fits inside one of `outer`'s (same or fewer models, locales, stages and environments, and at
 * least the same conditions); and it hides every field `outer` hides and locks every field
 * `outer` locks.
 */
export function broaderThan(
  inner: ContentRestrictions | null,
  outer: ContentRestrictions | null,
  permissions: readonly string[],
): string[] {
  if (!outer) return [];
  const problems: string[] = [];
  for (const action of CONTENT_ACTIONS) {
    const info = CONTENT_ACTION_INFO[action];
    if (!permissions.includes(info.permission)) continue;
    const limits = outer.rules.filter((rule) => rule.actions.includes(action));
    if (limits.length === 0) continue;
    const mine = (inner?.rules ?? []).filter((rule) => rule.actions.includes(action));
    if (
      mine.length === 0 ||
      !mine.every((rule) => limits.some((o) => ruleWithin(rule, o, action)))
    ) {
      problems.push(`${info.label}: your own rules allow less`);
    }
  }
  for (const limit of outer.fieldAccess) {
    const level = fieldAccessOf(inner?.fieldAccess ?? [], limit.modelId, limit.fieldId);
    if (level === "hidden" || level === limit.access) continue;
    problems.push(
      `A field you ${limit.access === "hidden" ? "can't see" : "can't edit"} must be ${limit.access === "hidden" ? "hidden" : "read-only or hidden"}`,
    );
  }
  return [...new Set(problems)];
}
