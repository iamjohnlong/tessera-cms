import { diffSchemas } from "../diff";
import { type ApiData, isComponentValue } from "../entryData";
import type { FieldType } from "../fieldTypes";
import { newId } from "../ids";
import { humanizeApiId, pluralize } from "../naming";
import type { SchemaOp } from "../ops";
import {
  EMPTY_SNAPSHOT,
  type FieldConfig,
  type FieldDef,
  type ModelDef,
  type ModelKind,
  type SchemaSnapshot,
  type Validations,
} from "../schemaTypes";

/**
 * Starter templates (MOD-13): a schema written by apiId, turned into a changeset with fresh ids
 * so it goes through `applyOps` like any other schema change, plus optional sample entries.
 */

/** A field by apiId; model, component and enumeration targets are named by apiId too. */
export interface TemplateField {
  apiId: string;
  type: FieldType;
  displayName?: string;
  description?: string;
  list?: boolean;
  required?: boolean;
  unique?: boolean;
  localized?: boolean;
  filterable?: boolean;
  searchable?: boolean;
  validations?: Validations;
  /** Reference targets, or the models rich text may embed. */
  models?: string[];
  components?: string[];
  enumeration?: string;
  /** apiId of the string field the slug is generated from. */
  slugFrom?: string;
  mimeTypes?: string[];
}

export interface TemplateModel {
  apiId: string;
  displayName: string;
  pluralApiId?: string;
  description?: string;
  kind?: ModelKind;
  /** apiId of the title field. */
  title?: string;
  /** Entries nest under a parent entry of the same model (MOD-16). */
  hierarchical?: boolean;
  fields: TemplateField[];
}

export interface TemplateEnumeration {
  apiId: string;
  displayName: string;
  /** Value apiId → display name. */
  values: Record<string, string>;
}

/**
 * A sample entry. `data` is API data, except that reference values (top level or inside
 * components) name the `key` of an earlier sample instead of an entry id.
 */
export interface TemplateSample {
  key: string;
  model: string;
  data: ApiData;
  publish: boolean;
}

export interface ProjectTemplate {
  id: string;
  name: string;
  description: string;
  enumerations: TemplateEnumeration[];
  models: TemplateModel[];
  samples: TemplateSample[];
}

/** The template's schema with fresh ids. A name that doesn't resolve fails in `applyOps`. */
export function templateSchema(template: ProjectTemplate): SchemaSnapshot {
  const modelIds: Record<string, string> = {};
  for (const model of template.models) modelIds[model.apiId] = newId("mdl");
  const enumerations = template.enumerations.map((enumeration) => ({
    id: newId("enm"),
    apiId: enumeration.apiId,
    displayName: enumeration.displayName,
    values: Object.entries(enumeration.values).map(([apiId, displayName]) => ({
      id: newId("val"),
      apiId,
      displayName,
    })),
  }));
  const enumerationIds: Record<string, string> = {};
  for (const enumeration of enumerations) enumerationIds[enumeration.apiId] = enumeration.id;
  const missing = (name: string) => `missing:${name}`;

  const models = template.models.map((spec): ModelDef => {
    const fieldIds: Record<string, string> = {};
    for (const field of spec.fields) fieldIds[field.apiId] = newId("fld");
    const fields = spec.fields.map((field): FieldDef => {
      const config: FieldConfig = {};
      if (field.models) {
        config.allowedModelIds = field.models.map((name) => modelIds[name] ?? missing(name));
      }
      if (field.components) {
        config.allowedComponentIds = field.components.map(
          (name) => modelIds[name] ?? missing(name),
        );
      }
      if (field.enumeration) {
        config.enumerationId = enumerationIds[field.enumeration] ?? missing(field.enumeration);
      }
      if (field.slugFrom) {
        config.slugSourceFieldId = fieldIds[field.slugFrom] ?? missing(field.slugFrom);
      }
      if (field.mimeTypes) config.allowedMimeTypes = field.mimeTypes;
      return {
        id: fieldIds[field.apiId] ?? missing(field.apiId),
        apiId: field.apiId,
        displayName: field.displayName ?? humanizeApiId(field.apiId),
        ...(field.description ? { description: field.description } : {}),
        type: field.type,
        list: field.list ?? false,
        required: field.required ?? false,
        unique: field.unique ?? false,
        localized: field.localized ?? false,
        visibility: "readWrite",
        filterable: field.filterable ?? false,
        searchable: field.searchable ?? false,
        ...(field.validations ? { validations: field.validations } : {}),
        ...(Object.keys(config).length > 0 ? { config } : {}),
      };
    });
    return {
      id: modelIds[spec.apiId] ?? missing(spec.apiId),
      apiId: spec.apiId,
      pluralApiId: spec.pluralApiId ?? pluralize(spec.apiId),
      displayName: spec.displayName,
      ...(spec.description ? { description: spec.description } : {}),
      kind: spec.kind ?? "model",
      fields,
      ...(spec.title ? { titleFieldId: fieldIds[spec.title] ?? missing(spec.title) } : {}),
      ...(spec.hierarchical ? { hierarchical: true } : {}),
    };
  });
  return { models, enumerations };
}

/** The ops that create the template's schema in an empty environment. */
export function templateOps(template: ProjectTemplate): SchemaOp[] {
  return diffSchemas(EMPTY_SNAPSHOT, templateSchema(template));
}

/**
 * Replaces the sample keys in reference fields (top level and inside components) with entry
 * ids from `idOf`. Other values are returned as they are.
 */
export function resolveSampleReferences(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: ApiData,
  idOf: (key: string) => string,
): ApiData {
  const resolved: ApiData = { ...data };
  for (const field of model.fields) {
    const value = data[field.apiId];
    if (value === undefined || value === null) continue;
    const resolveItem = (item: unknown): unknown => {
      if (field.type === "reference" && typeof item === "string") return idOf(item);
      if (field.type === "component" && isComponentValue(item)) {
        const component = snapshot.models.find(
          (candidate) => candidate.kind === "component" && candidate.apiId === item.component,
        );
        if (!component) return item;
        return {
          component: item.component,
          data: resolveSampleReferences(component, snapshot, item.data, idOf),
        };
      }
      return item;
    };
    resolved[field.apiId] = Array.isArray(value) ? value.map(resolveItem) : resolveItem(value);
  }
  return resolved;
}

/** A rich text document of paragraphs; a line starting with "## " becomes a heading. */
export function paragraphs(...lines: string[]): ApiData {
  return {
    type: "doc",
    content: lines.map((line) =>
      line.startsWith("## ")
        ? {
            type: "heading",
            attrs: { level: 2 },
            content: [{ type: "text", text: line.slice(3) }],
          }
        : { type: "paragraph", content: [{ type: "text", text: line }] },
    ),
  };
}

/** The SEO component every template shares. */
export const SEO_COMPONENT: TemplateModel = {
  apiId: "Seo",
  pluralApiId: "Seos",
  displayName: "SEO",
  kind: "component",
  title: "metaTitle",
  fields: [
    {
      apiId: "metaTitle",
      type: "string",
      validations: { maxLength: 70 },
      description: "Shown in search results and browser tabs; about 60 characters.",
    },
    {
      apiId: "metaDescription",
      type: "text",
      validations: { maxLength: 160 },
      description: "The snippet under the title in search results.",
    },
    { apiId: "ogImage", displayName: "Social image", type: "asset", mimeTypes: ["image/*"] },
    { apiId: "noIndex", displayName: "Hide from search engines", type: "boolean" },
  ],
};
