import {
  type FieldDef,
  type FieldType,
  INDEXABLE_TYPES,
  isDeepEqual,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { ContentGuard } from "./contentRules";
import { NEUTRAL_LOCALE } from "./entryStore";
import { describeEntry, type EntryView } from "./entryView";
import { describeInRelease, type ReleasePerspective } from "./releasePerspective";

/**
 * Reads entries for the content APIs: one stage, one locale chain, filters and ordering over any
 * filterable field. Filters are served from `fieldIndex` where one predicate can drive the
 * lookup; the rest are checked on the loaded entries. Requests that would scan more than
 * CANDIDATE_LIMIT documents fail with QUERY_TOO_BROAD instead of running slowly.
 */

export const CANDIDATE_LIMIT = 1000;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;

export class ContentQueryError extends Error {
  constructor(
    readonly code: "QUERY_TOO_BROAD" | "BAD_REQUEST",
    message: string,
  ) {
    super(message);
  }
}

export interface QueryScope {
  ctx: QueryCtx;
  snapshot: SchemaSnapshot;
  environment: Doc<"environments">;
  stage: string;
  chain: string[];
  /** Entry views loaded during this request, shared by every resolver. */
  views: Map<string, Promise<EntryView | null>>;
  /** Read the stage as it will be once this release runs (the release perspective). */
  release?: ReleasePerspective | undefined;
  /**
   * Content permissions of the caller (lib/contentRules.ts): entries it can't read are left
   * out, so a page can hold fewer entries than asked for while more remain; hidden fields are
   * left out of the data and can't be filtered or ordered on.
   */
  guard?: ContentGuard | undefined;
}

/** The release's items still to run, by entry id; fails when the release doesn't exist. */
async function releaseItems(release: ReleasePerspective) {
  const items = await release.items;
  if (!items) {
    throw new ContentQueryError("BAD_REQUEST", `No release "${release.releaseId}" here`);
  }
  return items;
}

export type SystemField = "id" | "createdAt" | "updatedAt" | "publishedAt";

export type FilterOp =
  | "eq"
  | "not"
  | "in"
  | "not_in"
  | "lt"
  | "lte"
  | "gt"
  | "gte"
  | "contains"
  | "not_contains"
  | "starts_with"
  | "not_starts_with"
  | "ends_with"
  | "not_ends_with"
  | "contains_some"
  | "contains_all"
  | "contains_none";

/** What one key of a where input filters on, e.g. `title_starts_with`. */
export interface FilterKey {
  target: { kind: "field"; field: FieldDef } | { kind: "system"; name: SystemField };
  op: FilterOp;
}

export type Where = { [key: string]: unknown };

/** Filters each filterable type offers, besides `<field>` itself (equality). */
const COMPARABLE: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  date: true,
  datetime: true,
};
const TEXTUAL: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
};

/**
 * The where keys a model offers, by name (`title_starts_with`), and what each filters: the
 * GraphQL API's where inputs and the REST API's `where` parameter both read this.
 */
export function whereKeys(model: ModelDef, snapshot: SchemaSnapshot): Map<string, FilterKey> {
  const keys = new Map<string, FilterKey>();
  keys.set("id", { target: { kind: "system", name: "id" }, op: "eq" });
  keys.set("id_in", { target: { kind: "system", name: "id" }, op: "in" });
  for (const name of ["createdAt", "updatedAt", "publishedAt"] as const) {
    for (const op of ["lt", "lte", "gt", "gte"] as const) {
      keys.set(`${name}_${op}`, { target: { kind: "system", name }, op });
    }
  }
  for (const field of model.fields) {
    if (!field.filterable || !INDEXABLE_TYPES[field.type]) continue;
    if (
      field.type === "enum" &&
      !snapshot.enumerations.some((enumeration) => enumeration.id === field.config?.enumerationId)
    ) {
      continue;
    }
    const target = { kind: "field", field } as const;
    const ops: [string, FilterOp][] = field.list
      ? [
          ["_contains_some", "contains_some"],
          ["_contains_all", "contains_all"],
          ["_contains_none", "contains_none"],
        ]
      : [
          ["", "eq"],
          ["_not", "not"],
          ["_in", "in"],
          ["_not_in", "not_in"],
          ...(COMPARABLE[field.type]
            ? (["lt", "lte", "gt", "gte"] as const).map((op): [string, FilterOp] => [`_${op}`, op])
            : []),
          ...(TEXTUAL[field.type]
            ? (
                [
                  "contains",
                  "not_contains",
                  "starts_with",
                  "not_starts_with",
                  "ends_with",
                  "not_ends_with",
                ] as const
              ).map((op): [string, FilterOp] => [`_${op}`, op])
            : []),
        ];
    for (const [suffix, op] of ops) keys.set(`${field.apiId}${suffix}`, { target, op });
  }
  return keys;
}

export interface FindArgs {
  where?: Where | null;
  /** `<field>_ASC` or `<field>_DESC`; defaults to `updatedAt_DESC`. */
  orderBy?: string | null;
  first?: number | null;
  skip?: number | null;
}

type IndexValue = string | number | boolean | null;

export function loadView(scope: QueryScope, id: string): Promise<EntryView | null> {
  const key = `${id}|${scope.stage}|${scope.chain.join(",")}|${scope.release?.releaseId ?? ""}`;
  let view = scope.views.get(key);
  if (!view) {
    view = (async () => {
      const entryId = scope.ctx.db.normalizeId("entries", id);
      const entry = entryId ? await scope.ctx.db.get(entryId) : null;
      if (!entry || entry.environmentId !== scope.environment._id) return null;
      const item = scope.release ? (await releaseItems(scope.release)).get(entry._id) : undefined;
      const target = {
        entry,
        snapshot: scope.snapshot,
        stage: scope.stage,
        chain: scope.chain,
      };
      const view =
        item?.stage === scope.stage
          ? await describeInRelease(scope.ctx, { ...target, item })
          : await describeEntry(scope.ctx, target);
      return view && scope.guard ? scope.guard.view(view) : view;
    })();
    scope.views.set(key, view);
  }
  return view;
}

/** Entries of `model` matching `args`, in order. */
export async function findEntries(
  scope: QueryScope,
  model: ModelDef,
  keys: ReadonlyMap<string, FilterKey>,
  args: FindArgs,
): Promise<EntryView[]> {
  const first = Math.min(args.first ?? DEFAULT_PAGE_SIZE, MAX_PAGE_SIZE);
  const skip = args.skip ?? 0;
  if (first < 0 || skip < 0)
    throw new ContentQueryError("BAD_REQUEST", "first and skip can't be negative");
  if (skip + first > CANDIDATE_LIMIT) {
    throw new ContentQueryError("QUERY_TOO_BROAD", `skip + first can't exceed ${CANDIDATE_LIMIT}`);
  }
  const where = args.where && Object.keys(args.where).length > 0 ? args.where : null;
  // Content permissions: hidden fields aren't filters (lib/contentRules.ts).
  const limited = scope.guard?.fields(model.id) ?? {};
  const visibleKeys = Object.values(limited).includes("hidden")
    ? new Map(
        [...keys].filter(
          ([, key]) => key.target.kind !== "field" || limited[key.target.field.apiId] !== "hidden",
        ),
      )
    : keys;
  if (where) checkWhere(where, visibleKeys);
  const order = parseOrder(model, args.orderBy ?? "updatedAt_DESC");
  if (typeof order.target !== "string" && limited[order.target.apiId] === "hidden") {
    throw new ContentQueryError("BAD_REQUEST", `Can't order by "${order.target.apiId}"`);
  }

  // In a release perspective the release's entries join every list, so the general path runs.
  const released = scope.release
    ? [...(await releaseItems(scope.release)).values()]
        .filter((item) => item.modelId === model.id && item.stage === scope.stage)
        .map((item) => item.entryId)
    : null;

  // Without filters, an order that an index already holds is read straight from the index.
  if (!where && !released && order.target === "updatedAt") {
    const docs = await scope.ctx.db
      .query("entryDocuments")
      .withIndex("by_list", (q) =>
        q
          .eq("environmentId", scope.environment._id)
          .eq("modelId", model.id)
          .eq("stage", scope.stage)
          .eq("locale", NEUTRAL_LOCALE),
      )
      .order(order.direction)
      .take(skip + first);
    return await loadViews(
      scope,
      docs.slice(skip).map((doc) => doc.entryId),
    );
  }
  if (!where && !released && typeof order.target !== "string" && !order.target.localized) {
    const field = order.target;
    const ids: Id<"entries">[] = [];
    const seen = new Set<string>();
    const rows = scope.ctx.db
      .query("fieldIndex")
      .withIndex("by_value", (q) =>
        q
          .eq("environmentId", scope.environment._id)
          .eq("modelId", model.id)
          .eq("stage", scope.stage)
          .eq("locale", NEUTRAL_LOCALE)
          .eq("fieldId", field.id),
      )
      .order(order.direction);
    for await (const row of rows) {
      if (seen.has(row.entryId)) continue;
      seen.add(row.entryId);
      ids.push(row.entryId);
      if (ids.length === skip + first) break;
    }
    return await loadViews(scope, ids.slice(skip));
  }

  const candidates =
    (where ? await driverIds(scope, model, keys, where) : null) ?? (await scanIds(scope, model));
  const views = (
    await loadViews(scope, released ? [...new Set([...candidates, ...released])] : candidates)
  ).filter((view) => !where || matches(view, where, keys));
  views.sort((a, b) => compareViews(a, b, order));
  return views.slice(skip, skip + first);
}

async function loadViews(scope: QueryScope, ids: readonly string[]): Promise<EntryView[]> {
  const views = await Promise.all(ids.map((id) => loadView(scope, id)));
  return views.filter((view) => view !== null);
}

async function scanIds(scope: QueryScope, model: ModelDef): Promise<string[]> {
  const docs = await scope.ctx.db
    .query("entryDocuments")
    .withIndex("by_list", (q) =>
      q
        .eq("environmentId", scope.environment._id)
        .eq("modelId", model.id)
        .eq("stage", scope.stage)
        .eq("locale", NEUTRAL_LOCALE),
    )
    .take(CANDIDATE_LIMIT + 1);
  if (docs.length > CANDIDATE_LIMIT) {
    throw new ContentQueryError(
      "QUERY_TOO_BROAD",
      `More than ${CANDIDATE_LIMIT} ${model.pluralApiId} to check: filter on a filterable field`,
    );
  }
  return docs.map((doc) => doc.entryId);
}

const DRIVER_RANK: Partial<Record<FilterOp, number>> = {
  eq: 1,
  in: 2,
  contains_some: 2,
  contains_all: 2,
  gt: 3,
  gte: 3,
  lt: 3,
  lte: 3,
};

/**
 * Candidate ids from the most selective top-level predicate an index can answer, or null when
 * none can. Every candidate is re-checked against the whole filter afterwards.
 */
async function driverIds(
  scope: QueryScope,
  model: ModelDef,
  keys: ReadonlyMap<string, FilterKey>,
  where: Where,
): Promise<string[] | null> {
  let best: { key: FilterKey; value: unknown; rank: number } | null = null;
  for (const [name, value] of Object.entries(where)) {
    const key = keys.get(name);
    if (!key || value === undefined) continue;
    if (key.target.kind === "system") {
      if (key.target.name === "id" && (key.op === "eq" || key.op === "in")) {
        return (Array.isArray(value) ? value : [value]).filter((id) => typeof id === "string");
      }
      continue;
    }
    const base = DRIVER_RANK[key.op];
    if (base === undefined) continue;
    const rank = key.op === "eq" && key.target.field.unique ? 0 : base;
    if (!best || rank < best.rank) best = { key, value, rank };
  }
  if (best?.key.target.kind !== "field") return null;
  const { field } = best.key.target;
  const op = best.key.op;
  const values = (Array.isArray(best.value) ? best.value : [best.value]).map((value) =>
    toIndexValue(scope.snapshot, field, value),
  );
  // A localized value may come from any locale of the chain, so each one is looked up.
  const locales = field.localized ? scope.chain : [NEUTRAL_LOCALE];
  const ids = new Set<string>();
  for (const locale of locales) {
    const lookups = op === "contains_all" ? values.slice(0, 1) : values;
    for (const value of lookups) {
      const rows = await scope.ctx.db
        .query("fieldIndex")
        .withIndex("by_value", (q) => {
          const prefix = q
            .eq("environmentId", scope.environment._id)
            .eq("modelId", model.id)
            .eq("stage", scope.stage)
            .eq("locale", locale)
            .eq("fieldId", field.id);
          // Index ranges span types (null < number < boolean < string): a number range stops
          // below `false`, and a string range starts at "".
          switch (op) {
            case "gt":
              return typeof value === "number"
                ? prefix.gt("value", value).lt("value", false)
                : prefix.gt("value", value);
            case "gte":
              return typeof value === "number"
                ? prefix.gte("value", value).lt("value", false)
                : prefix.gte("value", value);
            case "lt":
              return typeof value === "number"
                ? prefix.gt("value", null).lt("value", value)
                : prefix.gte("value", "").lt("value", value);
            case "lte":
              return typeof value === "number"
                ? prefix.gt("value", null).lte("value", value)
                : prefix.gte("value", "").lte("value", value);
            default:
              return prefix.eq("value", value);
          }
        })
        .take(CANDIDATE_LIMIT + 1);
      for (const row of rows) ids.add(row.entryId);
      if (ids.size > CANDIDATE_LIMIT) {
        throw new ContentQueryError(
          "QUERY_TOO_BROAD",
          `More than ${CANDIDATE_LIMIT} ${model.pluralApiId} match ${field.apiId}: narrow the filter`,
        );
      }
    }
  }
  return [...ids];
}

/** Enum filters name values by apiId; the index holds the stable value id. */
function toIndexValue(snapshot: SchemaSnapshot, field: FieldDef, value: unknown): IndexValue {
  if (field.type === "enum" && typeof value === "string") {
    const enumeration = snapshot.enumerations.find((e) => e.id === field.config?.enumerationId);
    return enumeration?.values.find((candidate) => candidate.apiId === value)?.id ?? value;
  }
  return typeof value === "string" || typeof value === "number" || typeof value === "boolean"
    ? value
    : null;
}

function systemValue(view: EntryView, name: SystemField): string | null {
  switch (name) {
    case "id":
      return view.id;
    case "createdAt":
      return new Date(view.createdAt).toISOString();
    case "updatedAt":
      return new Date(view.updatedAt).toISOString();
    case "publishedAt":
      return view.publishedAt === null ? null : new Date(view.publishedAt).toISOString();
  }
}

/** Rejects a filter with keys the model doesn't offer, even when there is nothing to match. */
function checkWhere(where: Where, keys: ReadonlyMap<string, FilterKey>) {
  for (const [name, value] of Object.entries(where)) {
    if (name === "AND" || name === "OR" || name === "NOT") {
      for (const item of Array.isArray(value) ? value : [value]) {
        if (typeof item !== "object" || item === null || Array.isArray(item)) {
          throw new ContentQueryError("BAD_REQUEST", `${name} takes filters`);
        }
        checkWhere(Object.fromEntries(Object.entries(item)), keys);
      }
    } else if (!keys.has(name)) {
      throw new ContentQueryError("BAD_REQUEST", `Unknown filter "${name}"`);
    }
  }
}

function matches(view: EntryView, where: Where, keys: ReadonlyMap<string, FilterKey>): boolean {
  for (const [name, expected] of Object.entries(where)) {
    if (expected === undefined) continue;
    if (name === "AND" || name === "OR" || name === "NOT") {
      const nested = (Array.isArray(expected) ? expected : [expected]).filter(
        (item): item is Where => typeof item === "object" && item !== null,
      );
      const results = nested.map((item) => matches(view, item, keys));
      if (name === "AND" && !results.every(Boolean)) return false;
      if (name === "OR" && !results.some(Boolean)) return false;
      if (name === "NOT" && results.some(Boolean)) return false;
      continue;
    }
    const key = keys.get(name);
    if (!key) throw new ContentQueryError("BAD_REQUEST", `Unknown filter "${name}"`);
    const actual =
      key.target.kind === "system"
        ? systemValue(view, key.target.name)
        : (view.data[key.target.field.apiId] ?? null);
    if (!test(key.op, actual, expected)) return false;
  }
  return true;
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function test(op: FilterOp, actual: unknown, expected: unknown): boolean {
  const list = Array.isArray(expected) ? expected : [expected];
  const text = typeof actual === "string" ? actual : null;
  const needle = typeof expected === "string" ? expected : "";
  switch (op) {
    case "eq":
      return isDeepEqual(actual, expected);
    case "not":
      return !isDeepEqual(actual, expected);
    case "in":
      return list.some((item) => isDeepEqual(actual, item));
    case "not_in":
      return !list.some((item) => isDeepEqual(actual, item));
    case "lt":
      return actual !== null && compare(actual, expected) < 0;
    case "lte":
      return actual !== null && compare(actual, expected) <= 0;
    case "gt":
      return actual !== null && compare(actual, expected) > 0;
    case "gte":
      return actual !== null && compare(actual, expected) >= 0;
    case "contains":
      return text?.includes(needle) === true;
    case "not_contains":
      return text?.includes(needle) !== true;
    case "starts_with":
      return text?.startsWith(needle) === true;
    case "not_starts_with":
      return text?.startsWith(needle) !== true;
    case "ends_with":
      return text?.endsWith(needle) === true;
    case "not_ends_with":
      return text?.endsWith(needle) !== true;
    case "contains_some":
      return Array.isArray(actual) && list.some((item) => actual.includes(item));
    case "contains_all":
      return Array.isArray(actual) && list.every((item) => actual.includes(item));
    case "contains_none":
      return !Array.isArray(actual) || !list.some((item) => actual.includes(item));
  }
}

interface Order {
  target: SystemField | FieldDef;
  direction: "asc" | "desc";
}

function parseOrder(model: ModelDef, orderBy: string): Order {
  const split = orderBy.lastIndexOf("_");
  const name = orderBy.slice(0, split);
  const direction = orderBy.slice(split + 1) === "ASC" ? "asc" : "desc";
  if (name === "createdAt" || name === "updatedAt" || name === "publishedAt") {
    return { target: name, direction };
  }
  const field = model.fields.find((candidate) => candidate.apiId === name);
  if (!field?.filterable || field.list) {
    throw new ContentQueryError("BAD_REQUEST", `Can't order by "${name}"`);
  }
  return { target: field, direction };
}

/** Orders by the target, missing values last, then by id so pages are stable. */
function compareViews(a: EntryView, b: EntryView, order: Order): number {
  const sortValue = (view: EntryView) =>
    typeof order.target === "string"
      ? systemValue(view, order.target)
      : (view.data[order.target.apiId] ?? null);
  const left = sortValue(a);
  const right = sortValue(b);
  if (left === null || right === null) {
    if (left !== right) return left === null ? 1 : -1;
  } else {
    const result = compare(left, right);
    if (result !== 0) return order.direction === "asc" ? result : -result;
  }
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}
