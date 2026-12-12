import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/**
 * What AI Assist, translation, tagging and content agents are told about a field (FS-06): its
 * AI instructions, or its help text when it has none.
 */
export declare const fieldAiInstructions: (field: Pick<FieldDef, "aiInstructions" | "description">) => string | undefined;
/**
 * The schema invariants of the field settings added for FS-03, FS-06, FS-08, FT-04, FT-09 and
 * FT-19: each setting is on a field type that has it, and is well-formed. `applyOps` reports
 * them under the field's path.
 */
export declare function fieldSettingProblems(model: ModelDef, snapshot: SchemaSnapshot, field: FieldDef): string[];
