import { type Infer, v } from "convex/values";
import type { FieldType } from "./fieldTypes";
import { parseRichText, richTextToPlainText } from "./richText";
import type { FieldDef, ModelDef } from "./schemaTypes";
import { isMissingValue } from "./validateEntry";

/**
 * Content views: how the Studio's entry table shows a model, which columns, filters and sort,
 * saved under a name. Columns, filters and sorts name fields by their stable id, so views
 * survive apiId renames, or name one of the entries' own properties below.
 */

/** `workflowStep`: the entry's step in its model's review workflow, by step id. */
export const SYSTEM_COLUMNS = [
  "updatedAt",
  "createdAt",
  "publishedAt",
  "stages",
  "workflowStep",
] as const;
export type SystemColumn = (typeof SYSTEM_COLUMNS)[number];

export const FILTER_OPS = [
  "eq",
  "neq",
  "contains",
  "notContains",
  "gt",
  "gte",
  "lt",
  "lte",
  "empty",
  "notEmpty",
] as const;
export type FilterOp = (typeof FILTER_OPS)[number];

export const tableFilterV = v.object({
  /** A field id, or a system column. */
  field: v.string(),
  op: v.union(...FILTER_OPS.map((op) => v.literal(op))),
  value: v.optional(v.union(v.string(), v.number(), v.boolean(), v.null())),
});
export type TableFilter = Infer<typeof tableFilterV>;

export const tableSortV = v.object({
  field: v.string(),
  direction: v.union(v.literal("asc"), v.literal("desc")),
});
export type TableSort = Infer<typeof tableSortV>;

export const viewConfigV = v.object({
  columns: v.array(v.string()),
  filters: v.array(tableFilterV),
  sort: tableSortV,
});
export type ViewConfig = Infer<typeof viewConfigV>;

export const MAX_VIEW_COLUMNS = 30;
export const MAX_VIEW_FILTERS = 20;

/** The view every model starts with: its title (or first field), when it changed, its stages. */
export function defaultViewConfig(model: ModelDef): ViewConfig {
  const title = model.fields.find((field) => field.id === model.titleFieldId) ?? model.fields[0];
  return {
    columns: [...(title ? [title.id] : []), "updatedAt", "stages"],
    filters: [],
    sort: { field: "updatedAt", direction: "desc" },
  };
}

const isSystemColumn = (key: string): key is SystemColumn =>
  SYSTEM_COLUMNS.some((column) => column === key);

const TEXT_OPS: FilterOp[] = ["contains", "notContains", "eq", "neq", "empty", "notEmpty"];
const NUMBER_OPS: FilterOp[] = ["eq", "neq", "gt", "gte", "lt", "lte", "empty", "notEmpty"];
const DATE_OPS: FilterOp[] = ["eq", "lt", "gt", "empty", "notEmpty"];
const PRESENCE_OPS: FilterOp[] = ["empty", "notEmpty"];

const OPS_BY_TYPE: Record<FieldType, FilterOp[]> = {
  string: TEXT_OPS,
  text: TEXT_OPS,
  markdown: TEXT_OPS,
  code: TEXT_OPS,
  slug: TEXT_OPS,
  email: TEXT_OPS,
  url: TEXT_OPS,
  color: TEXT_OPS,
  richText: ["contains", "notContains", "empty", "notEmpty"],
  int: NUMBER_OPS,
  float: NUMBER_OPS,
  boolean: ["eq"],
  date: DATE_OPS,
  datetime: DATE_OPS,
  enum: ["eq", "neq", "empty", "notEmpty"],
  json: PRESENCE_OPS,
  location: PRESENCE_OPS,
  reference: PRESENCE_OPS,
  asset: PRESENCE_OPS,
  component: PRESENCE_OPS,
  // Taxonomies: by term; a `@<termId>` value matches the term or any term below it (the
  // caller resolves those subtrees, see `matchesFilter`).
  taxonomy: ["eq", "neq", "empty", "notEmpty"],
  // Remote fields have no stored value to filter on (docs/REMOTE-CONTENT.md).
  remote: [],
  externalReference: PRESENCE_OPS,
};

/** Lists of these types can be filtered by whether they hold a value. */
const LIST_MATCH_TYPES: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
  color: true,
  enum: true,
  taxonomy: true,
};

/** The filters a field (or system column) supports. Lists check whether they hold a value. */
export function filterOpsFor(field: FieldDef | SystemColumn): FilterOp[] {
  if (typeof field === "string") {
    return field === "stages"
      ? ["contains", "notContains"]
      : field === "workflowStep"
        ? ["eq", "neq"]
        : ["eq", "lt", "gt"];
  }
  if (field.list && LIST_MATCH_TYPES[field.type]) {
    return ["contains", "notContains", "empty", "notEmpty"];
  }
  if (field.list) return PRESENCE_OPS;
  return OPS_BY_TYPE[field.type];
}

/** Whether a field's column can sort the table: indexed fields holding one value. */
export const isSortable = (field: FieldDef | SystemColumn): boolean =>
  typeof field === "string"
    ? field === "updatedAt" || field === "createdAt"
    : // A taxonomy field's index also holds its terms' ancestors (`@` rows), so it can't sort.
      field.filterable && !field.list && field.type !== "taxonomy";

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

const lower = (value: unknown) => (typeof value === "string" ? value.toLowerCase() : "");

/** The text a value is searched by: strings as they are, rich text as its plain text. */
function textOf(field: FieldDef, value: unknown): string {
  if (field.type !== "richText") return typeof value === "string" ? value : "";
  const parsed = parseRichText(value);
  return "document" in parsed ? richTextToPlainText(parsed.document) : "";
}

/** Dates compare by day, `YYYY-MM-DD`; timestamps and datetimes by their UTC day. */
function dayOf(value: unknown): string | null {
  if (typeof value === "number") return new Date(value).toISOString().slice(0, 10);
  return typeof value === "string" && value.length >= 10 ? value.slice(0, 10) : null;
}

function compareDay(op: FilterOp, day: string | null, target: unknown): boolean {
  if (day === null || typeof target !== "string") return false;
  if (op === "eq") return day === target;
  if (op === "lt") return day < target;
  if (op === "gt") return day > target;
  return false;
}

/**
 * Whether a row passes a filter. Unknown fields and incomplete filters pass. `within` maps a
 * taxonomy filter's `@<termId>` value to that term's subtree (the term and every term below it).
 */
export function matchesFilter(
  model: ModelDef,
  row: TableRow,
  filter: TableFilter,
  within?: ReadonlyMap<string, ReadonlySet<string>>,
): boolean {
  const { op } = filter;
  const target = filter.value ?? null;
  if (isSystemColumn(filter.field)) {
    if (filter.field === "stages") {
      const has = row.documentInStages.includes(String(target));
      return op === "notContains" ? !has : has;
    }
    if (filter.field === "workflowStep") {
      if (target === null || target === "") return true;
      const same = (row.workflowStep ?? null) === target;
      return op === "neq" ? !same : same;
    }
    return compareDay(op, dayOf(row[filter.field]), target);
  }
  const field = model.fields.find((candidate) => candidate.id === filter.field);
  if (!field) return true;
  const value = row.data[field.apiId] ?? null;
  if (op === "empty") return isMissingValue(value);
  if (op === "notEmpty") return !isMissingValue(value);
  if (target === null || target === "") return true;

  if (field.type === "taxonomy") {
    const terms = Array.isArray(value) ? value : [value];
    const subtree = typeof target === "string" ? within?.get(target) : undefined;
    const has = terms.some((term) => (subtree ? subtree.has(String(term)) : term === target));
    return op === "neq" || op === "notContains" ? !has : has;
  }
  if (field.list) {
    const has = Array.isArray(value) && value.some((item) => lower(item) === lower(target));
    return op === "notContains" ? !has : op === "contains" ? has : true;
  }
  switch (field.type) {
    case "int":
    case "float": {
      if (typeof value !== "number" || typeof target !== "number") return op === "neq";
      if (op === "eq") return value === target;
      if (op === "neq") return value !== target;
      if (op === "gt") return value > target;
      if (op === "gte") return value >= target;
      if (op === "lt") return value < target;
      if (op === "lte") return value <= target;
      return true;
    }
    case "boolean":
      return (value === true) === (target === true);
    case "date":
    case "datetime":
      return compareDay(op, dayOf(value), target);
    default: {
      const text = textOf(field, value).toLowerCase();
      const wanted = String(target).toLowerCase();
      if (op === "contains") return text.includes(wanted);
      if (op === "notContains") return !text.includes(wanted);
      if (op === "eq") return text === wanted;
      if (op === "neq") return text !== wanted;
      return true;
    }
  }
}

/**
 * Problems with a view's config against the model: unknown columns, filters a field doesn't
 * support, a sort the table can't run. Empty when the config is usable.
 */
export function viewConfigProblems(model: ModelDef, config: ViewConfig): string[] {
  const problems: string[] = [];
  const fieldOf = (key: string): FieldDef | SystemColumn | undefined =>
    isSystemColumn(key) ? key : model.fields.find((field) => field.id === key);
  if (config.columns.length > MAX_VIEW_COLUMNS)
    problems.push(`Show at most ${MAX_VIEW_COLUMNS} columns`);
  for (const column of config.columns) {
    if (!fieldOf(column)) problems.push(`Column "${column}" isn't a field of ${model.displayName}`);
  }
  if (config.filters.length > MAX_VIEW_FILTERS)
    problems.push(`Use at most ${MAX_VIEW_FILTERS} filters`);
  for (const filter of config.filters) {
    const field = fieldOf(filter.field);
    if (!field)
      problems.push(`Filter field "${filter.field}" isn't a field of ${model.displayName}`);
    else if (!filterOpsFor(field).includes(filter.op)) {
      problems.push(
        `"${typeof field === "string" ? field : field.displayName}" can't be filtered with "${filter.op}"`,
      );
    }
  }
  const sortField = fieldOf(config.sort.field);
  if (!sortField || !isSortable(sortField)) {
    problems.push("Sort by when entries changed or were created, or by a filterable field");
  }
  return problems;
}
