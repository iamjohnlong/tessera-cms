import type { FieldType } from "./fieldTypes.js";
import type { FieldDef, ModelDef } from "./schemaTypes.js";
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
export declare const VARIANT_CAPABLE_TYPES: Partial<Record<FieldType, true>>;
/** Fields the content API adds to entries of models with variants; user fields can't take them. */
export declare const VARIANT_FIELD_API_IDS: readonly string[];
/** Variants an entry may have unless its environment sets another limit. */
export declare const DEFAULT_MAX_VARIANTS = 30;
/** The highest limit an environment can set. */
export declare const MAX_VARIANTS_LIMIT = 100;
/** Segments one variant may target. */
export declare const MAX_VARIANT_SEGMENTS = 20;
/** The fields a variant of `model` can override, in model order; none when it has no variants. */
export declare function variantFields(model: ModelDef): FieldDef[];
/**
 * The model a variant's data is validated against: only its variant fields, without conditions
 * (they can name fields a variant doesn't hold). Required fields stay required only when the
 * variant sets them (`present`, by apiId): a field a variant leaves out falls back to the entry.
 */
export declare function variantModel(model: ModelDef, present: ReadonlySet<string>): ModelDef;
