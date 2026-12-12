import type { Infer } from "convex/values";
import type { FieldType } from "./fieldTypes.js";
import type { EnumerationDef, FieldDef, fieldConditionRuleV, fieldConditionV, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/**
 * Conditional fields (MOD-14): a field's `config.showWhen` decides whether the editor shows it,
 * and `config.requiredWhen` whether it must have a value to publish. Rules name other fields of
 * the same model (inside a component: its sibling fields) by id. Conditions are a Studio and
 * validation concern: the content APIs return values as stored, shown or not.
 */
export type FieldCondition = Infer<typeof fieldConditionV>;
export type FieldConditionRule = Infer<typeof fieldConditionRuleV>;
/** The two conditions a field can have, as config keys. */
export declare const CONDITION_KEYS: readonly ["showWhen", "requiredWhen"];
export type ConditionKey = (typeof CONDITION_KEYS)[number];
/**
 * Types `eq`, `not` and `in` can compare, with the JS type their values have. Other types (rich
 * text, references, components, JSON…) only take `isEmpty` and `isNotEmpty`.
 */
export declare const COMPARABLE_CONDITION_TYPES: Partial<Record<FieldType, "string" | "number" | "boolean">>;
/** Whether a field shows in the editor, and whether it must have a value to publish. */
export interface FieldConditionState {
    visible: boolean;
    required: boolean;
}
/** The ids of the fields a field's conditions read. */
export declare function conditionFieldIds(field: FieldDef): string[];
/** Whether one rule holds for `value`, the other field's API value (a list: its items). */
export declare function ruleHolds(rule: FieldConditionRule, value: unknown): boolean;
/**
 * Each field's state for `data` (API data of `model`, keyed by apiId). A field without
 * `showWhen` is visible; a rule on a hidden field reads it as empty, so hiding cascades. Hidden
 * fields keep their values but aren't validated or required.
 */
export declare function fieldConditionStates(model: ModelDef, data: Readonly<Record<string, unknown>>): Record<string, FieldConditionState>;
/** A condition's problems: missing fields, the field itself, operators or values that don't fit. */
export declare function checkFieldConditions(model: ModelDef, enumerationsById: ReadonlyMap<string, EnumerationDef>, modelPath: string): {
    path: string;
    message: string;
}[];
/** After `fieldId` is deleted: its rules go, and so does a condition left without rules. */
export declare function pruneConditions(model: ModelDef, fieldId: string): void;
/**
 * After an enumeration's values are renamed (same value id, new apiId), conditions on its enum
 * fields compare with the new apiIds.
 */
export declare function renameConditionValues(snapshot: SchemaSnapshot, enumerationId: string, renamed: ReadonlyMap<string, string>): void;
