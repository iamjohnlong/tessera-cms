import type { FieldType } from "./fieldTypes";
import type { FieldDef, ModelDef } from "./schemaTypes";

/**
 * Variants (PERS-01, docs/VARIANTS.md). A model with `variants` lets each entry have variants:
 * each targets one or more segments and overrides the entry's `variant` fields. Variants are
 * drafted, published and unpublished separately from the entry they belong to.
 */

/**
 * Types a field can vary by variant: values that stand on their own. References, components,
 * assets, taxonomy terms and remote data are left out, because the content API tracks them in
 * reverse lookups ("where used", reference filters) that only follow the base entry.
 */
export const VARIANT_CAPABLE_TYPES: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  code: true,
  slug: true,
  richText: true,
  int: true,
  float: true,
  boolean: true,
  date: true,
  datetime: true,
  json: true,
  color: true,
  location: true,
  enum: true,
  email: true,
  url: true,
};

/** Fields the content API adds to entries of models with variants; user fields can't take them. */
export const VARIANT_FIELD_API_IDS: readonly string[] = ["variant", "variants"];

/** Variants an entry may have unless its environment sets another limit. */
export const DEFAULT_MAX_VARIANTS = 30;
/** The highest limit an environment can set. */
export const MAX_VARIANTS_LIMIT = 100;
/** Segments one variant may target. */
export const MAX_VARIANT_SEGMENTS = 20;

/** The fields a variant of `model` can override, in model order; none when it has no variants. */
export function variantFields(model: ModelDef): FieldDef[] {
  return model.variants ? model.fields.filter((field) => field.variant === true) : [];
}

/**
 * The model a variant's data is validated against: only its variant fields, without conditions
 * (they can name fields a variant doesn't hold). Required fields stay required only when the
 * variant sets them (`present`, by apiId): a field a variant leaves out falls back to the entry.
 */
export function variantModel(model: ModelDef, present: ReadonlySet<string>): ModelDef {
  return {
    ...model,
    fields: variantFields(model).map((field) => {
      const { showWhen: _show, requiredWhen: _required, ...config } = field.config ?? {};
      return {
        ...field,
        required: field.required && present.has(field.apiId),
        ...(field.config ? { config } : {}),
      };
    }),
  };
}
