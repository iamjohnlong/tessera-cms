import {
  CODE_LANGUAGES,
  type ConditionInput,
  type ConditionRuleInput,
  type EnumerationInput,
  type FieldCondition,
  type FieldDef,
  type FieldInput,
  type GroupInput,
  humanizeApiId,
  type ModelDef,
  type ModelInput,
  pluralize,
  type SchemaSnapshot,
  slugTemplateToApiIds,
  type TaxonomyInput,
} from "@tessera-cms/core";
import type { SettingsConfig, TesseraConfig } from "./config";
import type { KeptConfig } from "./pullKeep";

/**
 * `tessera pull`: the config that describes a snapshot, and the environment's settings when the
 * token may read them, as TypeScript. Defaults are left out (see `resolveConfig`), ids are kept
 * so renames in code stay renames, and references name models, fields, enumerations and
 * taxonomies by apiId. Taxonomy terms are data and stay out (see `config.ts`). `kept` is what
 * the replaced file had besides that (`pullKeep.ts`), written back as it was.
 */
export function printConfig(
  snapshot: SchemaSnapshot,
  settings: SettingsConfig = {},
  kept: KeptConfig = { statements: [], properties: [] },
): string {
  const config: TesseraConfig = {
    ...(snapshot.enumerations.length > 0
      ? { enumerations: snapshot.enumerations.map(toEnumerationInput) }
      : {}),
    ...(snapshot.taxonomies?.length
      ? {
          taxonomies: snapshot.taxonomies.map(
            (taxonomy): TaxonomyInput => ({
              id: taxonomy.id,
              apiId: taxonomy.apiId,
              ...(taxonomy.displayName !== humanizeApiId(taxonomy.apiId)
                ? { displayName: taxonomy.displayName }
                : {}),
              ...(taxonomy.description !== undefined ? { description: taxonomy.description } : {}),
            }),
          ),
        }
      : {}),
    models: snapshot.models.map((model) => toModelInput(model, snapshot)),
    ...settings,
  };
  const body =
    kept.properties.length === 0
      ? printValue(config, 0)
      : `{\n${[
          ...Object.entries(config)
            .filter(([, value]) => value !== undefined)
            .map(([key, value]) => `${key}: ${printValue(value, 2)}`),
          ...kept.properties,
        ]
          .map((entry) => `  ${entry},`)
          .join("\n")}\n}`;
  return [
    "// Schema and settings as code: `tessera plan` shows what `tessera apply` would change.",
    'import { defineConfig } from "@tessera-cms/cli";',
    ...(kept.statements.length > 0 ? ["", ...kept.statements] : []),
    "",
    `export default defineConfig(${body});`,
    "",
  ].join("\n");
}

function toEnumerationInput(enumeration: SchemaSnapshot["enumerations"][number]) {
  const input: EnumerationInput = {
    id: enumeration.id,
    apiId: enumeration.apiId,
    ...(enumeration.displayName !== humanizeApiId(enumeration.apiId)
      ? { displayName: enumeration.displayName }
      : {}),
    values: enumeration.values.map((value) => ({
      id: value.id,
      apiId: value.apiId,
      ...(value.displayName !== value.apiId ? { displayName: value.displayName } : {}),
    })),
  };
  return input;
}

function toModelInput(model: ModelDef, snapshot: SchemaSnapshot): ModelInput {
  const titleField = model.fields.find((field) => field.id === model.titleFieldId);
  return {
    id: model.id,
    apiId: model.apiId,
    ...(model.pluralApiId !== pluralize(model.apiId) ? { pluralApiId: model.pluralApiId } : {}),
    ...(model.displayName !== humanizeApiId(model.apiId) ? { displayName: model.displayName } : {}),
    ...(model.description !== undefined ? { description: model.description } : {}),
    ...(model.kind !== "model" ? { kind: model.kind } : {}),
    ...(model.hierarchical ? { hierarchical: true } : {}),
    ...(model.variants ? { variants: true } : {}),
    ...(titleField ? { titleField: titleField.apiId } : {}),
    ...(model.groups
      ? {
          groups: model.groups.map(
            (group): GroupInput => ({
              id: group.id,
              apiId: group.apiId,
              ...(group.displayName !== humanizeApiId(group.apiId)
                ? { displayName: group.displayName }
                : {}),
              kind: group.kind,
              ...(group.description !== undefined ? { description: group.description } : {}),
              ...(group.collapsed !== undefined ? { collapsed: group.collapsed } : {}),
            }),
          ),
        }
      : {}),
    fields: model.fields.map((field) => toFieldInput(field, model, snapshot)),
  };
}

function toFieldInput(field: FieldDef, model: ModelDef, snapshot: SchemaSnapshot): FieldInput {
  const modelApiId = (id: string) =>
    snapshot.models.find((candidate) => candidate.id === id)?.apiId ?? id;
  const { config } = field;
  const enumeration = snapshot.enumerations.find((e) => e.id === config?.enumerationId);
  const taxonomy = snapshot.taxonomies?.find((t) => t.id === config?.taxonomyId);
  const slugSource = model.fields.find((f) => f.id === config?.slugSourceFieldId);
  const codeLanguage = CODE_LANGUAGES.find((language) => language === config?.codeLanguage);
  const group = model.groups?.find((candidate) => candidate.id === field.groupId);
  const inverseOwner = snapshot.models.find((m) => m.id === config?.inverseOf?.modelId);
  const inverseField = inverseOwner?.fields.find((f) => f.id === config?.inverseOf?.fieldId);
  // Conditional fields: one rule prints bare, several as { all } or { any }; fields by apiId.
  const condition = (input: FieldCondition): ConditionInput => {
    const rules = input.rules.map(
      (rule): ConditionRuleInput => ({
        field: model.fields.find((f) => f.id === rule.fieldId)?.apiId ?? rule.fieldId,
        op: rule.op,
        ...(rule.value !== undefined ? { value: rule.value } : {}),
      }),
    );
    const [only] = rules;
    if (only && rules.length === 1 && input.match === "all") return only;
    return input.match === "all" ? { all: rules } : { any: rules };
  };
  const flags = (
    ["list", "required", "unique", "localized", "filterable", "searchable", "variant"] as const
  )
    .filter((flag) => field[flag])
    .map((flag) => [flag, true]);
  return {
    id: field.id,
    apiId: field.apiId,
    ...(field.displayName !== humanizeApiId(field.apiId) ? { displayName: field.displayName } : {}),
    ...(field.description !== undefined ? { description: field.description } : {}),
    ...(field.placeholder !== undefined ? { placeholder: field.placeholder } : {}),
    ...(field.aiInstructions !== undefined ? { aiInstructions: field.aiInstructions } : {}),
    ...(field.deprecated ? { deprecated: true } : {}),
    ...(field.deprecationReason !== undefined
      ? { deprecationReason: field.deprecationReason }
      : {}),
    type: field.type,
    ...Object.fromEntries(flags),
    ...(field.visibility !== "readWrite" ? { visibility: field.visibility } : {}),
    ...(field.initialValue !== undefined ? { initialValue: field.initialValue } : {}),
    ...(field.validations ? { validations: field.validations } : {}),
    // Two-way references: an inverse field names its owning field; its model follows from it.
    ...(inverseOwner && inverseField
      ? { inverseOf: `${inverseOwner.apiId}.${inverseField.apiId}` }
      : config?.allowedModelIds
        ? { models: config.allowedModelIds.map(modelApiId) }
        : {}),
    ...(config?.allowedComponentIds
      ? { components: config.allowedComponentIds.map(modelApiId) }
      : {}),
    ...(enumeration ? { enumeration: enumeration.apiId } : {}),
    ...(taxonomy ? { taxonomy: taxonomy.apiId } : {}),
    ...(config?.leafOnly ? { leafOnly: true } : {}),
    ...(config?.rootTermId ? { rootTerm: config.rootTermId } : {}),
    ...(config?.stega === undefined ? {} : { stega: config.stega }),
    ...(slugSource ? { slugSource: slugSource.apiId } : {}),
    ...(config?.slugTemplate
      ? { slugTemplate: slugTemplateToApiIds(model, snapshot, config.slugTemplate) }
      : {}),
    ...(config?.jsonSchema !== undefined ? { jsonSchema: JSON.parse(config.jsonSchema) } : {}),
    ...(codeLanguage ? { codeLanguage } : {}),
    ...(config?.assetRules ? { assetRules: config.assetRules } : {}),
    ...(config?.allowedMimeTypes ? { mimeTypes: config.allowedMimeTypes } : {}),
    ...(config?.allowAssetEmbeds ? { assetEmbeds: true } : {}),
    ...(config?.remoteSourceId ? { remoteSource: config.remoteSourceId } : {}),
    ...(config?.remoteType ? { remoteType: config.remoteType } : {}),
    ...(config?.remoteRequest ? { remoteRequest: config.remoteRequest } : {}),
    ...(group ? { group: group.apiId } : {}),
    ...(config?.showWhen ? { showWhen: condition(config.showWhen) } : {}),
    ...(config?.requiredWhen ? { requiredWhen: condition(config.requiredWhen) } : {}),
  };
}

const LINE_WIDTH = 100;
const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/** A value as a TypeScript literal: on one line when it fits, else one entry per line. */
function printValue(value: unknown, indent: number): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "undefined";
  const entries = Array.isArray(value)
    ? value.map((item) => printValue(item, indent + 2))
    : Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .map(
          ([key, item]) =>
            `${IDENTIFIER.test(key) ? key : JSON.stringify(key)}: ${printValue(item, indent + 2)}`,
        );
  const [open, close] = Array.isArray(value) ? ["[", "]"] : ["{", "}"];
  if (entries.length === 0) return `${open}${close}`;
  const inline = Array.isArray(value) ? `[${entries.join(", ")}]` : `{ ${entries.join(", ")} }`;
  if (!inline.includes("\n") && indent + inline.length <= LINE_WIDTH) return inline;
  const pad = " ".repeat(indent + 2);
  return `${open}\n${entries.map((entry) => `${pad}${entry},`).join("\n")}\n${" ".repeat(indent)}${close}`;
}
