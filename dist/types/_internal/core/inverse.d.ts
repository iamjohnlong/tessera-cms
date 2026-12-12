import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes.js";
/**
 * Two-way references (MOD-06, docs/SCHEMA.md). A reference field can have an inverse field on
 * each model it targets. The owning field stores the links; an inverse field stores nothing
 * and reads the entries whose owning field points at the entry, so the two sides never
 * disagree. Writing an inverse field writes the owning entries.
 */
/** The most owning entries one edit of an inverse field may change. */
export declare const MAX_INVERSE_EDIT_ENTRIES = 50;
/** One two-way reference: the owning field and its inverse on one of the models it targets. */
export interface ReferencePair {
    ownerModel: ModelDef;
    owner: FieldDef;
    inverseModel: ModelDef;
    inverse: FieldDef;
}
/** How many entries each side of a pair holds, read from the owning side. */
export type PairCardinality = "oneToOne" | "manyToOne" | "oneToMany" | "manyToMany";
export declare function isInverseField(field: Pick<FieldDef, "type" | "config">): boolean;
/** The pair `field` (of `model`) is the inverse side of; null when it isn't one, or it dangles. */
export declare function pairOfInverse(snapshot: SchemaSnapshot, model: ModelDef, field: FieldDef): ReferencePair | null;
/** Every two-way reference of the schema. */
export declare function referencePairs(snapshot: SchemaSnapshot): ReferencePair[];
/** The pairs `field` (of the model `modelId`) owns: one per target model with an inverse field. */
export declare function pairsOfOwner(snapshot: SchemaSnapshot, modelId: string, fieldId: string): ReferencePair[];
/** The inverse fields of `model`, each with its owning side. */
export declare function inversePairsOf(snapshot: SchemaSnapshot, model: ModelDef): ReferencePair[];
export declare function pairCardinality(pair: ReferencePair): PairCardinality;
/** `1:1`, `n:1`, `1:n` or `n:m`, read from the owning side. */
export declare function cardinalityLabel(pair: ReferencePair): string;
/**
 * What's wrong with `field` of `model` as an inverse field: schema invariants `applyOps` checks.
 * `deletedModels` are the models the ops deleted, by id, so the message can say what to do.
 */
export declare function inverseFieldProblems(model: ModelDef, field: FieldDef, modelsById: ReadonlyMap<string, ModelDef>, deletedModels?: ReadonlyMap<string, {
    apiId: string;
}>): string[];
