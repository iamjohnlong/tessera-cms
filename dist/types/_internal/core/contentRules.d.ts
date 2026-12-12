import { type Infer } from "convex/values";
import type { Permission } from "./permissions.js";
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
export declare const CONTENT_ACTIONS: readonly ["read", "readVersions", "create", "update", "delete", "publish", "unpublish", "transition", "comment"];
export type ContentAction = (typeof CONTENT_ACTIONS)[number];
/** What each action is called in the Studio, and the base permission that caps it. */
export declare const CONTENT_ACTION_INFO: Record<ContentAction, {
    label: string;
    permission: Permission;
}>;
/**
 * Actions a rule's `stages` limit: the stage read, or published to or unpublished from. The
 * others act on the draft, so `stages` doesn't apply to them.
 */
export declare const STAGED_ACTIONS: Partial<Record<ContentAction, true>>;
export declare const CONDITION_OPS: readonly ["eq", "not", "in"];
export type ConditionOp = (typeof CONDITION_OPS)[number];
/** Field types a condition can test. */
export declare const CONDITION_FIELD_TYPES: readonly ["string", "slug", "email", "url", "int", "float", "boolean", "date", "datetime", "enum", "reference"];
export declare const contentActionV: import("convex/values").VUnion<"comment" | "create" | "delete" | "publish" | "read" | "readVersions" | "transition" | "unpublish" | "update", import("convex/values").VLiteral<"comment" | "create" | "delete" | "publish" | "read" | "readVersions" | "transition" | "unpublish" | "update", "required">[], "required", never>;
/**
 * One test of an entry's field (by stable field id) in the locale acted on. `eq` and `not`
 * compare with `value`; `in` takes a list. On lists and references, `eq` and `in` match when
 * any item matches (Hygraph's `_some`), and `not` when none does. Enum values are apiIds,
 * references entry ids.
 */
export declare const contentConditionV: import("convex/values").VObject<{
    fieldId: string;
    op: "eq" | "in" | "not";
    value: any;
}, {
    fieldId: import("convex/values").VString<string, "required">;
    op: import("convex/values").VUnion<"eq" | "in" | "not", import("convex/values").VLiteral<"eq" | "in" | "not", "required">[], "required", never>;
    value: import("convex/values").VAny<any, "required", string>;
}, "required", "fieldId" | "op" | "value" | `value.${string}`>;
export declare const contentRuleV: import("convex/values").VObject<{
    actions: ("comment" | "create" | "delete" | "publish" | "read" | "readVersions" | "transition" | "unpublish" | "update")[];
    environments?: string[] | undefined;
    locales?: string[] | undefined;
    modelIds?: string[] | undefined;
    stages?: string[] | undefined;
    where?: {
        fieldId: string;
        op: "eq" | "in" | "not";
        value: any;
    }[] | undefined;
}, {
    actions: import("convex/values").VArray<("comment" | "create" | "delete" | "publish" | "read" | "readVersions" | "transition" | "unpublish" | "update")[], import("convex/values").VUnion<"comment" | "create" | "delete" | "publish" | "read" | "readVersions" | "transition" | "unpublish" | "update", import("convex/values").VLiteral<"comment" | "create" | "delete" | "publish" | "read" | "readVersions" | "transition" | "unpublish" | "update", "required">[], "required", never>, "required">;
    /** Stable model ids; absent: every model. A rule with `where` names exactly one model. */
    modelIds: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    /** Locale codes; absent: every locale. */
    locales: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    /** Stage apiIds, for STAGED_ACTIONS; absent: every stage. */
    stages: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    /** Environment apiIds; absent: every environment. */
    environments: import("convex/values").VArray<string[] | undefined, import("convex/values").VString<string, "required">, "optional">;
    /** Every condition must hold; absent or empty: no condition. */
    where: import("convex/values").VArray<{
        fieldId: string;
        op: "eq" | "in" | "not";
        value: any;
    }[] | undefined, import("convex/values").VObject<{
        fieldId: string;
        op: "eq" | "in" | "not";
        value: any;
    }, {
        fieldId: import("convex/values").VString<string, "required">;
        op: import("convex/values").VUnion<"eq" | "in" | "not", import("convex/values").VLiteral<"eq" | "in" | "not", "required">[], "required", never>;
        value: import("convex/values").VAny<any, "required", string>;
    }, "required", "fieldId" | "op" | "value" | `value.${string}`>, "optional">;
}, "required", "actions" | "environments" | "locales" | "modelIds" | "stages" | "where">;
export declare const FIELD_ACCESS_LEVELS: readonly ["hidden", "readOnly"];
export type FieldAccessLevel = (typeof FIELD_ACCESS_LEVELS)[number];
export declare const fieldAccessV: import("convex/values").VObject<{
    access: "hidden" | "readOnly";
    fieldId: string;
    modelId: string;
}, {
    modelId: import("convex/values").VString<string, "required">;
    fieldId: import("convex/values").VString<string, "required">;
    access: import("convex/values").VUnion<"hidden" | "readOnly", [import("convex/values").VLiteral<"hidden", "required">, import("convex/values").VLiteral<"readOnly", "required">], "required", never>;
}, "required", "access" | "fieldId" | "modelId">;
export type ContentCondition = Infer<typeof contentConditionV>;
export type ContentRule = Infer<typeof contentRuleV>;
export type FieldAccess = Infer<typeof fieldAccessV>;
export declare const MAX_CONTENT_RULES = 50;
export declare const MAX_RULE_CONDITIONS = 10;
export declare const MAX_FIELD_ACCESS = 500;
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
/** Whether `rule` covers `target`: its scope includes it and its conditions hold. */
export declare function ruleMatches(rule: ContentRule, target: ContentTarget): boolean;
/**
 * Whether the rules allow `target`. The base permission has been checked already; no rule
 * naming the action leaves it as the base permission says.
 */
export declare function rulesAllow(rules: readonly ContentRule[], target: ContentTarget): boolean;
/** A field's access level, or undefined when it's readable and writable. */
export declare function fieldAccessOf(fieldAccess: readonly FieldAccess[], modelId: string, fieldId: string): FieldAccessLevel | undefined;
/**
 * Why `inner` (a role with `permissions`) would let its holders do more than `outer` lets its
 * holder; empty when it wouldn't. `outer` null means unrestricted. A role is no broader when,
 * for every action its permissions allow that `outer` has rules for, it has rules too and each
 * fits inside one of `outer`'s (same or fewer models, locales, stages and environments, and at
 * least the same conditions); and it hides every field `outer` hides and locks every field
 * `outer` locks.
 */
export declare function broaderThan(inner: ContentRestrictions | null, outer: ContentRestrictions | null, permissions: readonly string[]): string[];
