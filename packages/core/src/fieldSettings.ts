import { assetRulesProblems } from "./assetRules";
import { CODE_LANGUAGES } from "./fieldTypes";
import { jsonSchemaProblem } from "./jsonSchema";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";
import { slugTemplateProblems } from "./slugTemplate";

/**
 * What AI Assist, translation, tagging and content agents are told about a field (FS-06): its
 * AI instructions, or its help text when it has none.
 */
export const fieldAiInstructions = (field: Pick<FieldDef, "aiInstructions" | "description">) =>
  field.aiInstructions ?? field.description;

/**
 * The schema invariants of the field settings added for FS-03, FS-06, FS-08, FT-04, FT-09 and
 * FT-19: each setting is on a field type that has it, and is well-formed. `applyOps` reports
 * them under the field's path.
 */
export function fieldSettingProblems(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  field: FieldDef,
): string[] {
  const problems: string[] = [];
  const config = field.config ?? {};
  if (field.deprecationReason !== undefined && !field.deprecated) {
    problems.push("Only a deprecated field has a deprecation reason");
  }
  problems.push(...slugTemplateProblems(model, snapshot, field));
  if (config.jsonSchema !== undefined) {
    if (field.type !== "json") problems.push("Only JSON fields have a JSON Schema");
    else {
      const problem = jsonSchemaProblem(config.jsonSchema);
      if (problem) problems.push(problem);
    }
  }
  if (config.codeLanguage !== undefined) {
    if (field.type !== "code") problems.push("Only code fields have a language");
    else if (!(CODE_LANGUAGES as readonly string[]).includes(config.codeLanguage)) {
      problems.push(
        `"${config.codeLanguage}" isn't a code language; use one of ${CODE_LANGUAGES.join(", ")}`,
      );
    }
  }
  if (config.assetRules !== undefined) {
    // Rich text fields embedding assets apply them to embedded files (docs/RICH-TEXT.md).
    if (field.type !== "asset" && !(field.type === "richText" && config.allowAssetEmbeds)) {
      problems.push("Only asset fields and rich text fields embedding assets have asset rules");
    } else problems.push(...assetRulesProblems(config.assetRules));
  }
  return problems;
}
