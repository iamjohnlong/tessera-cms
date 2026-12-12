import { type Infer } from "convex/values";
import { type SchemaIssue } from "./applyOps.js";
import type { SchemaOp } from "./ops.js";
import type { SchemaSnapshot } from "./schemaTypes.js";
/**
 * Schema import (MOD-12): copy models, components, enumerations and taxonomies from another
 * schema (another project or environment, or a starter template) into this one, as ops for a
 * draft changeset. Picked items pull in what they need (referenced models, components,
 * enumerations, taxonomies). Every copy gets new ids, so it's independent of its source. A name
 * that's taken is resolved by renaming the copy with a number suffix, or by merging into the
 * existing element when their shapes agree (only missing fields or values are added).
 */
export type SchemaImportKind = "model" | "singleton" | "component" | "enumeration" | "taxonomy";
/** How to resolve a name conflict, by the source item's apiId. */
export declare const schemaImportResolutionV: import("convex/values").VUnion<{
    action: "rename";
    apiId?: string | undefined;
    pluralApiId?: string | undefined;
} | {
    action: "merge";
}, [import("convex/values").VObject<{
    action: "rename";
    apiId?: string | undefined;
    pluralApiId?: string | undefined;
}, {
    action: import("convex/values").VLiteral<"rename", "required">;
    apiId: import("convex/values").VString<string | undefined, "optional">;
    pluralApiId: import("convex/values").VString<string | undefined, "optional">;
}, "required", "action" | "apiId" | "pluralApiId">, import("convex/values").VObject<{
    action: "merge";
}, {
    action: import("convex/values").VLiteral<"merge", "required">;
}, "required", "action">], "required", "action" | "apiId" | "pluralApiId">;
export type SchemaImportResolution = Infer<typeof schemaImportResolutionV>;
export interface SchemaImportConflict {
    /** The existing element whose name the item's apiId (or plural apiId) takes. */
    existingId: string;
    existingApiId: string;
    existingKind: SchemaImportKind;
    /** Whether merging into it works: same kind, and shared fields agree on type and list. */
    mergeable: boolean;
    /** Why it can't be merged. */
    reason?: string;
}
export interface SchemaImportItem {
    kind: SchemaImportKind;
    sourceId: string;
    apiId: string;
    displayName: string;
    /** Picked by the person (dependencies can be picked too). */
    selected: boolean;
    /** apiIds of the items that need this one; empty when only picked. */
    requiredBy: string[];
    conflict: SchemaImportConflict | null;
    action: "create" | "rename" | "merge";
    /** The name the item gets here (the existing element's when merged). */
    targetApiId: string;
    targetPluralApiId?: string;
    /** Merges: the field (or enumeration value) apiIds added to the existing element. */
    adds: string[];
}
export interface SchemaImportPlan {
    items: SchemaImportItem[];
    ops: SchemaOp[];
    /** Why the ops don't apply, from `applyOps`; empty when they do. */
    issues: SchemaIssue[];
}
/**
 * The plan for importing `selection` (source apiIds) from `source` into `target`, with
 * `resolutions` for the conflicts (rename by default). Pure, except for the new ids.
 */
export declare function planSchemaImport(source: SchemaSnapshot, target: SchemaSnapshot, selection: readonly string[], resolutions?: Readonly<Record<string, SchemaImportResolution>>): SchemaImportPlan;
