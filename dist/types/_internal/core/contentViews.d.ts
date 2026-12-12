import { type Infer } from "convex/values";
import type { FieldDef, ModelDef } from "./schemaTypes.js";
/**
 * Content views: how the Studio's entry table shows a model, which columns, filters and sort,
 * saved under a name. Columns, filters and sorts name fields by their stable id, so views
 * survive apiId renames, or name one of the entries' own properties below.
 */
/** `workflowStep`: the entry's step in its model's review workflow, by step id. */
export declare const SYSTEM_COLUMNS: readonly ["updatedAt", "createdAt", "publishedAt", "stages", "workflowStep"];
export type SystemColumn = (typeof SYSTEM_COLUMNS)[number];
export declare const FILTER_OPS: readonly ["eq", "neq", "contains", "notContains", "gt", "gte", "lt", "lte", "empty", "notEmpty"];
export type FilterOp = (typeof FILTER_OPS)[number];
export declare const tableFilterV: import("convex/values").VObject<{
    field: string;
    op: "contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty";
    value?: string | number | boolean | null | undefined;
}, {
    /** A field id, or a system column. */
    field: import("convex/values").VString<string, "required">;
    op: import("convex/values").VUnion<"contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty", import("convex/values").VLiteral<"contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty", "required">[], "required", never>;
    value: import("convex/values").VUnion<string | number | boolean | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VFloat64<number, "required">, import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
}, "required", "field" | "op" | "value">;
export type TableFilter = Infer<typeof tableFilterV>;
export declare const tableSortV: import("convex/values").VObject<{
    direction: "asc" | "desc";
    field: string;
}, {
    field: import("convex/values").VString<string, "required">;
    direction: import("convex/values").VUnion<"asc" | "desc", [import("convex/values").VLiteral<"asc", "required">, import("convex/values").VLiteral<"desc", "required">], "required", never>;
}, "required", "direction" | "field">;
export type TableSort = Infer<typeof tableSortV>;
export declare const viewConfigV: import("convex/values").VObject<{
    columns: string[];
    filters: {
        field: string;
        op: "contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty";
        value?: string | number | boolean | null | undefined;
    }[];
    sort: {
        direction: "asc" | "desc";
        field: string;
    };
}, {
    columns: import("convex/values").VArray<string[], import("convex/values").VString<string, "required">, "required">;
    filters: import("convex/values").VArray<{
        field: string;
        op: "contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty";
        value?: string | number | boolean | null | undefined;
    }[], import("convex/values").VObject<{
        field: string;
        op: "contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty";
        value?: string | number | boolean | null | undefined;
    }, {
        /** A field id, or a system column. */
        field: import("convex/values").VString<string, "required">;
        op: import("convex/values").VUnion<"contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty", import("convex/values").VLiteral<"contains" | "empty" | "eq" | "gt" | "gte" | "lt" | "lte" | "neq" | "notContains" | "notEmpty", "required">[], "required", never>;
        value: import("convex/values").VUnion<string | number | boolean | null | undefined, [import("convex/values").VString<string, "required">, import("convex/values").VFloat64<number, "required">, import("convex/values").VBoolean<boolean, "required">, import("convex/values").VNull<null, "required">], "optional", never>;
    }, "required", "field" | "op" | "value">, "required">;
    sort: import("convex/values").VObject<{
        direction: "asc" | "desc";
        field: string;
    }, {
        field: import("convex/values").VString<string, "required">;
        direction: import("convex/values").VUnion<"asc" | "desc", [import("convex/values").VLiteral<"asc", "required">, import("convex/values").VLiteral<"desc", "required">], "required", never>;
    }, "required", "direction" | "field">;
}, "required", "columns" | "filters" | "sort" | "sort.direction" | "sort.field">;
export type ViewConfig = Infer<typeof viewConfigV>;
export declare const MAX_VIEW_COLUMNS = 30;
export declare const MAX_VIEW_FILTERS = 20;
/** The view every model starts with: its title (or first field), when it changed, its stages. */
export declare function defaultViewConfig(model: ModelDef): ViewConfig;
/** The filters a field (or system column) supports. Lists check whether they hold a value. */
export declare function filterOpsFor(field: FieldDef | SystemColumn): FilterOp[];
/** Whether a field's column can sort the table: indexed fields holding one value. */
export declare const isSortable: (field: FieldDef | SystemColumn) => boolean;
/** The row's values that views read: its fields by apiId, and its own properties. */
export interface TableRow {
    data: Record<string, unknown>;
    createdAt: number;
    updatedAt: number;
    publishedAt: number | null;
    documentInStages: string[];
    /** The id of the workflow step the entry is in; absent when its model has no workflow. */
    workflowStep?: string | null;
}
/**
 * Whether a row passes a filter. Unknown fields and incomplete filters pass. `within` maps a
 * taxonomy filter's `@<termId>` value to that term's subtree (the term and every term below it).
 */
export declare function matchesFilter(model: ModelDef, row: TableRow, filter: TableFilter, within?: ReadonlyMap<string, ReadonlySet<string>>): boolean;
/**
 * Problems with a view's config against the model: unknown columns, filters a field doesn't
 * support, a sort the table can't run. Empty when the config is usable.
 */
export declare function viewConfigProblems(model: ModelDef, config: ViewConfig): string[];
