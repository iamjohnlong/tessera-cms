import {
  type ApiData,
  buildSearchText,
  type FieldDef,
  type FieldType,
  INDEXABLE_TYPES,
  isComponentValue,
  isDeepEqual,
  type ModelDef,
  parseRichText,
  richTextToPlainText,
  type SchemaSnapshot,
  searchableLocations,
  TERM_WITHIN_PREFIX,
  toStored,
} from "@tessera/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import type { ContentGuard } from "./contentRules";
import { NEUTRAL_LOCALE } from "./entryStore";
import { describeEntry, type EntryView } from "./entryView";
import { hierarchyDriverIds } from "./hierarchy";
import { describeInRelease, type ReleasePerspective } from "./releasePerspective";
import type { RemoteContext } from "./remoteContent";
import { isSearchableModel, lookupSimilar, parseSimilar, type SemanticErrorCode } from "./semantic";
import { resolveTaxonomyWhere } from "./taxonomies";

/**
 * Reads entries for the content APIs: one stage, one locale chain, filters and ordering. One
 * top-level predicate drives the lookup when an index can answer it: `id`, `_search` (the
 * search index), or an equality, list or range filter on a filterable field (`fieldIndex`).
 * Every candidate is then checked against the whole filter, which is how the filters no index
 * holds work: text (case-insensitive too), rich text, list length and component filters.
 * Requests that would check more than CANDIDATE_LIMIT entries fail with QUERY_TOO_BROAD
 * instead of running slowly or answering with part of the result.
 */

export const CANDIDATE_LIMIT = 1000;
export const DEFAULT_PAGE_SIZE = 25;
export const MAX_PAGE_SIZE = 100;
/** The most words `_search` takes: the search index's limit. */
export const MAX_SEARCH_WORDS = 16;

export class ContentQueryError extends Error {
  constructor(
    readonly code: "QUERY_TOO_BROAD" | "BAD_REQUEST" | SemanticErrorCode,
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
  /** Remote data of a REST read (lib/remoteContent.ts); absent where it isn't fetched. */
  remote?: RemoteContext | undefined;
  /**
   * Variants (lib/variants.ts, docs/VARIANTS.md): the reader's segments by apiId, in priority
   * order. Entries of models with variants are read with their first matching variant's
   * fields over their own; filters, ordering and search still use the entries' own values.
   */
  segments?: readonly string[] | undefined;
}

/** The release's items still to run, by entry id; fails when the release doesn't exist. */
async function releaseItems(release: ReleasePerspective) {
  const items = await release.items;
  if (!items) {
    throw new ContentQueryError("BAD_REQUEST", `No release "${release.releaseId}" here`);
  }
  return items;
}

/** `parent`, `path` and `descendants` (`_descendants_of`): hierarchical models (lib/hierarchy.ts). */
export type SystemField =
  | "id"
  | "createdAt"
  | "updatedAt"
  | "publishedAt"
  | "parent"
  | "path"
  | "descendants";

/** Filters that compare one value: a field's, or for list filters the list. */
export type ValueOp =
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
  | "contains_i"
  | "not_contains_i"
  | "starts_with_i"
  | "ends_with_i"
  | "contains_some"
  | "contains_all"
  | "contains_none"
  | "length"
  | "length_gt"
  | "length_lt"
  /** Taxonomy fields: the term or a term below it; `_descendants_of`: entries below an entry. */
  | "descendants_of";

/** Filters on component fields: `seo: { … }` for one component, `blocks_some: { … }` for lists. */
export type ComponentOp = "component" | "some" | "every" | "none";

export type FilterOp = ValueOp | ComponentOp | "search" | "similar";

type FieldTarget = { kind: "field"; field: FieldDef };

/** What one key of a where input filters on, e.g. `title_starts_with`. */
export type FilterKey =
  | { target: FieldTarget | { kind: "system"; name: SystemField }; op: ValueOp }
  /** `_search`: full-text search over the model's searchable fields. */
  | { target: { kind: "search"; model: ModelDef; snapshot: SchemaSnapshot }; op: "search" }
  /** `_similar`: semantic search, driven by the vector index (lib/semantic.ts). */
  | { target: { kind: "similar"; model: ModelDef }; op: "similar" }
  | {
      target: FieldTarget;
      op: ComponentOp;
      /**
       * The where keys of each component the field allows, by apiId. With several, the filter
       * names the component it matches: `{ Hero: { heading_contains: "x" } }`.
       */
      components: ReadonlyMap<string, ReadonlyMap<string, FilterKey>>;
    };

export type Where = { [key: string]: unknown };

/** Keys that take a list of values. */
export const LIST_OPS: Partial<Record<FilterOp, true>> = {
  in: true,
  not_in: true,
  contains_some: true,
  contains_all: true,
  contains_none: true,
};

/** Keys that take a number of items. */
export const LENGTH_OPS: Partial<Record<FilterOp, true>> = {
  length: true,
  length_gt: true,
  length_lt: true,
};

/** What the filters beyond the comparisons do, for the API schemas. */
export const FILTER_DESCRIPTIONS: Partial<Record<FilterOp, string>> = {
  search:
    "Full-text search over the searchable fields: entries holding every word (the last may be the start of a word), ignoring case. Without orderBy the best matches come first.",
  similar:
    'Semantic search: the entries closest in meaning to `text`, or to the entry `id` ("more like this"; it is left out). `limit` (default 50, at most 200) caps how many of the closest are considered before the other filters; `threshold` (-1 to 1) drops weaker matches. Without orderBy the closest come first. Top level only; HTTP API only (not live queries).',
  contains_i: "Contains the text, ignoring case.",
  not_contains_i: "Doesn't contain the text, ignoring case.",
  starts_with_i: "Starts with the text, ignoring case.",
  ends_with_i: "Ends with the text, ignoring case.",
  length: "Holds exactly this many items (an empty field holds 0).",
  length_gt: "Holds more than this many items.",
  length_lt: "Holds fewer than this many items.",
  descendants_of:
    "Taxonomy fields: this term (by apiId) or any term below it. `_descendants_of`: entries anywhere below this entry.",
  component: "The component matches the filter; null: the field is empty.",
  some: "At least one component matches the filter.",
  every: "Every component matches the filter (true when there are none).",
  none: "No component matches the filter.",
};

/** Types with range filters, besides equality. */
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
/** Types with text filters: `_contains`, `_starts_with`, `_ends_with`, their negations and `_i` forms. */
const TEXTUAL: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  email: true,
  url: true,
};
/** Types whose lists have `_contains_some`, `_contains_all` and `_contains_none`. */
const LISTABLE: Partial<Record<FieldType, true>> = {
  ...TEXTUAL,
  int: true,
  float: true,
  boolean: true,
  date: true,
  datetime: true,
  enum: true,
  color: true,
  taxonomy: true,
};

const RANGE_OPS = ["lt", "lte", "gt", "gte"] as const;
const TEXT_OPS = [
  "contains",
  "not_contains",
  "starts_with",
  "not_starts_with",
  "ends_with",
  "not_ends_with",
  "contains_i",
  "not_contains_i",
  "starts_with_i",
  "ends_with_i",
] as const;

/** The value filters a field offers; `compared` adds equality, `_in` and range filters. */
function valueOps(field: FieldDef, compared: boolean): readonly ValueOp[] {
  // Taxonomy terms match their whole subtree (lib/taxonomies.ts).
  const subtree = field.type === "taxonomy" ? (["descendants_of"] as const) : [];
  if (field.list) {
    return [
      ...(LISTABLE[field.type]
        ? (["contains_some", "contains_all", "contains_none"] as const)
        : []),
      ...subtree,
      "length",
      "length_gt",
      "length_lt",
    ];
  }
  // Rich text filters match its plain text.
  if (field.type === "richText")
    return ["contains", "not_contains", "contains_i", "not_contains_i"];
  return [
    ...(compared ? (["eq", "not", "in", "not_in"] as const) : []),
    ...(compared && COMPARABLE[field.type] ? RANGE_OPS : []),
    ...(TEXTUAL[field.type] ? TEXT_OPS : []),
    ...subtree,
  ];
}

/**
 * The where keys a model offers, by name (`title_starts_with`), and what each filters: the
 * GraphQL API's where inputs and the REST API's `where` parameter both read this.
 */
export function whereKeys(model: ModelDef, snapshot: SchemaSnapshot): Map<string, FilterKey> {
  const keys = new Map<string, FilterKey>();
  keys.set("id", { target: { kind: "system", name: "id" }, op: "eq" });
  keys.set("id_in", { target: { kind: "system", name: "id" }, op: "in" });
  for (const name of ["createdAt", "updatedAt", "publishedAt"] as const) {
    for (const op of RANGE_OPS) {
      keys.set(`${name}_${op}`, { target: { kind: "system", name }, op });
    }
  }
  // Searchable text, inside components too (docs/LOCALIZATION.md).
  const searchable = searchableLocations(model, snapshot);
  if (searchable.neutral || searchable.localized) {
    keys.set("_search", { target: { kind: "search", model, snapshot }, op: "search" });
  }
  // Semantic search (docs/SEMANTIC-SEARCH.md): models whose searchable text is indexed.
  if (isSearchableModel(model, snapshot)) {
    keys.set("_similar", { target: { kind: "similar", model }, op: "similar" });
  }
  addFieldKeys(keys, model, snapshot, new Map());
  // Hierarchies: the parent (null: top level), entries below an entry, and the slug path.
  if (model.hierarchical) {
    keys.set("parent", { target: { kind: "system", name: "parent" }, op: "eq" });
    keys.set("_descendants_of", {
      target: { kind: "system", name: "descendants" },
      op: "descendants_of",
    });
    keys.set("path", { target: { kind: "system", name: "path" }, op: "eq" });
  }
  return keys;
}

/**
 * Adds the keys of `model`'s fields. Equality and range filters need a filterable field, except
 * inside components: their fields are never indexed, and every one is compared on the loaded
 * entry. `components` holds the keys of the components built so far, by model id.
 */
function addFieldKeys(
  keys: Map<string, FilterKey>,
  model: ModelDef,
  snapshot: SchemaSnapshot,
  components: Map<string, Map<string, FilterKey>>,
) {
  for (const field of model.fields) {
    if (
      field.type === "enum" &&
      !snapshot.enumerations.some((enumeration) => enumeration.id === field.config?.enumerationId)
    ) {
      continue;
    }
    const target = { kind: "field", field } as const;
    const fieldKeys: FilterKey[] = [];
    if (field.type === "component") {
      const allowed = new Map<string, ReadonlyMap<string, FilterKey>>();
      for (const id of field.config?.allowedComponentIds ?? []) {
        const component = snapshot.models.find(
          (candidate) => candidate.id === id && candidate.kind === "component",
        );
        if (!component) continue;
        let componentKeys = components.get(component.id);
        if (!componentKeys) {
          // Registered before it's filled, so a component inside itself can't recurse forever.
          componentKeys = new Map();
          components.set(component.id, componentKeys);
          addFieldKeys(componentKeys, component, snapshot, components);
        }
        allowed.set(component.apiId, componentKeys);
      }
      if (allowed.size === 0) continue;
      for (const op of field.list
        ? (["some", "every", "none"] as const)
        : (["component"] as const)) {
        fieldKeys.push({ target, op, components: allowed });
      }
    }
    const compared =
      INDEXABLE_TYPES[field.type] === true && (model.kind === "component" || field.filterable);
    for (const op of valueOps(field, compared)) fieldKeys.push({ target, op });
    for (const key of fieldKeys) {
      const bare = key.op === "eq" || key.op === "component";
      keys.set(bare ? field.apiId : `${field.apiId}_${key.op}`, key);
    }
  }
}

export interface FindArgs {
  where?: Where | null;
  /** `<field>_ASC` or `<field>_DESC`; defaults to `updatedAt_DESC`, or with `_search` relevance. */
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
  const given = args.where && Object.keys(args.where).length > 0 ? args.where : null;
  // Content permissions: hidden fields aren't filters (lib/contentRules.ts).
  const limited = scope.guard?.fields(model.id) ?? {};
  const visibleKeys = Object.values(limited).includes("hidden")
    ? new Map(
        [...keys].filter(
          ([, key]) => key.target.kind !== "field" || limited[key.target.field.apiId] !== "hidden",
        ),
      )
    : keys;
  if (given) checkWhere(given, visibleKeys);
  // Taxonomy filters name terms by apiId: resolved to term ids and subtrees (lib/taxonomies.ts).
  const where = given && (await resolveTaxonomyWhere(scope, keys, given));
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

  const driver = where ? await driverIds(scope, model, keys, where) : null;
  const candidates = driver?.ids ?? (await scanIds(scope, model));
  const views = (
    await loadViews(scope, released ? [...new Set([...candidates, ...released])] : candidates)
  ).filter((view) => !where || matches(view.data, where, keys, view));
  // `_search` without an orderBy keeps the search index's relevance order.
  if (!driver?.ranked || args.orderBy) views.sort((a, b) => compareViews(a, b, order));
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
      `More than ${CANDIDATE_LIMIT} ${model.pluralApiId} to check: add a filter an index answers (equality, _in, range or list filter on a filterable field, or _search)`,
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
  descendants_of: 1,
};
/** Hierarchy filters (lib/hierarchy.ts): a path names one entry; parents and subtrees, a few. */
const HIERARCHY_RANK: Partial<Record<SystemField, number>> = {
  path: 0,
  parent: 1,
  descendants: 1,
};
/** `_search` drives ahead of every index filter but equality on a unique field. */
const SEARCH_RANK = 0.5;

/**
 * Candidate ids from the most selective top-level predicate an index can answer, or null when
 * none can; `ranked` when they come from the search index, best match first. Every candidate
 * is re-checked against the whole filter afterwards.
 */
async function driverIds(
  scope: QueryScope,
  model: ModelDef,
  keys: ReadonlyMap<string, FilterKey>,
  where: Where,
): Promise<{ ids: string[]; ranked: boolean } | null> {
  let best: { key: FilterKey; value: unknown; rank: number } | null = null;
  let search: string[] = [];
  for (const [name, value] of Object.entries(where)) {
    // `_similar` always drives: it restricts the result to the closest entries.
    if (keys.get(name)?.op === "similar" && value !== undefined && value !== null) {
      return await similarIds(scope, model, value);
    }
    const key = keys.get(name);
    if (!key || value === undefined) continue;
    const { target } = key;
    if (target.kind === "system") {
      if (target.name === "id" && (key.op === "eq" || key.op === "in")) {
        const ids = (Array.isArray(value) ? value : [value]).filter((id) => typeof id === "string");
        return { ids, ranked: false };
      }
      const rank = HIERARCHY_RANK[target.name];
      if (rank !== undefined && (!best || rank < best.rank)) best = { key, value, rank };
      continue;
    }
    if (target.kind === "search") {
      if (typeof value === "string") search = searchWords(value);
      continue;
    }
    if (target.kind === "similar") continue;
    // Only filterable fields have index rows; other filters are checked on the loaded entries.
    const base = DRIVER_RANK[key.op];
    if (base === undefined || !target.field.filterable || !INDEXABLE_TYPES[target.field.type]) {
      continue;
    }
    const rank = key.op === "eq" && target.field.unique ? 0 : base;
    if (!best || rank < best.rank) best = { key, value, rank };
  }
  if (search.length > 0 && (!best || best.rank > SEARCH_RANK)) {
    return { ids: await searchIds(scope, model, search), ranked: true };
  }
  if (best?.key.target.kind === "system") {
    const ids = await hierarchyDriverIds(
      scope,
      model,
      best.key.target.name,
      best.value,
      CANDIDATE_LIMIT + 1,
    );
    if (ids.length > CANDIDATE_LIMIT) {
      throw new ContentQueryError(
        "QUERY_TOO_BROAD",
        `More than ${CANDIDATE_LIMIT} ${model.pluralApiId} match: narrow the filter`,
      );
    }
    return { ids, ranked: false };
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
    // `_descendants_of` reads the `@` rows of the subtree's root term (lib/taxonomies.ts).
    const lookups =
      op === "contains_all"
        ? values.slice(0, 1)
        : op === "descendants_of"
          ? values.slice(0, 1).map((value) => `${TERM_WITHIN_PREFIX}${String(value)}`)
          : values;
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
  return { ids: [...ids], ranked: false };
}

/**
 * `_similar`'s candidates, closest first, from the vector index through the request's HTTP
 * action (lib/semantic.ts): none on the run that asks for them. "More like this" needs an entry
 * the reader can read in this stage.
 */
async function similarIds(
  scope: QueryScope,
  model: ModelDef,
  value: unknown,
): Promise<{ ids: string[]; ranked: boolean }> {
  const request = parseSimilar(value);
  if ("error" in request) throw new ContentQueryError("BAD_REQUEST", request.error);
  if (request.id !== undefined && !(await loadView(scope, request.id))) {
    throw new ContentQueryError(
      "BAD_REQUEST",
      `_similar.id: no entry "${request.id}" in ${scope.stage} to compare with`,
    );
  }
  const found = await lookupSimilar(scope, [model], request);
  if (found.status === "error") throw new ContentQueryError(found.code, found.message);
  return { ids: found.status === "ready" ? found.hits.map((hit) => hit.id) : [], ranked: true };
}

/**
 * Entries whose searchable text has any of `words`, best match first. The search index holds
 * each document's text: localized fields' in the locale documents of the chain, the others' in
 * the neutral one. An entry ranks by its best-ranked document.
 */
async function searchIds(scope: QueryScope, model: ModelDef, words: string[]): Promise<string[]> {
  const searchable = searchableLocations(model, scope.snapshot);
  const locales = [
    ...(searchable.localized ? scope.chain : []),
    ...(searchable.neutral ? [NEUTRAL_LOCALE] : []),
  ];
  const ranks = new Map<string, number>();
  for (const locale of locales) {
    const docs = await scope.ctx.db
      .query("entryDocuments")
      .withSearchIndex("search_text", (q) =>
        q
          .search("searchText", words.join(" "))
          .eq("environmentId", scope.environment._id)
          .eq("modelId", model.id)
          .eq("stage", scope.stage)
          .eq("locale", locale),
      )
      .take(CANDIDATE_LIMIT + 1);
    docs.forEach((doc, rank) => {
      const known = ranks.get(doc.entryId);
      if (known === undefined || rank < known) ranks.set(doc.entryId, rank);
    });
    if (docs.length > CANDIDATE_LIMIT || ranks.size > CANDIDATE_LIMIT) {
      throw new ContentQueryError(
        "QUERY_TOO_BROAD",
        `More than ${CANDIDATE_LIMIT} ${model.pluralApiId} have a word of _search: search for fewer, rarer words`,
      );
    }
  }
  return [...ranks].sort((a, b) => a[1] - b[1]).map(([id]) => id);
}

/** Words as the search index splits text: at whitespace and punctuation, lowercased, ≤32 chars. */
function searchWords(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "")
    .map((word) => word.slice(0, 32));
}

/** Whether the searchable fields of `data` hold every word of `text`, the last as a word's start. */
function matchesSearch(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: ApiData,
  text: string,
): boolean {
  const words = searchWords(text);
  if (words.length === 0) return true;
  const stored = toStored(model, snapshot, data);
  const found = new Set(searchWords(buildSearchText(model, snapshot, stored)));
  const last = words.length - 1;
  return words.every((word, index) =>
    index < last ? found.has(word) : [...found].some((candidate) => candidate.startsWith(word)),
  );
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

function systemValue(view: EntryView, name: SystemField): string | string[] | null {
  switch (name) {
    case "id":
      return view.id;
    case "createdAt":
      return new Date(view.createdAt).toISOString();
    case "updatedAt":
      return new Date(view.updatedAt).toISOString();
    case "publishedAt":
      return view.publishedAt === null ? null : new Date(view.publishedAt).toISOString();
    case "parent":
      return view.hierarchy?.parentId ?? null;
    case "path":
      return view.hierarchy?.path ?? null;
    case "descendants":
      return view.hierarchy?.ancestorIds ?? [];
  }
}

const isWhere = (value: unknown): value is Where =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** `value` as a nested filter, or BAD_REQUEST naming the key that was given it. */
function whereOf(value: unknown, name: string): Where {
  if (!isWhere(value)) throw new ContentQueryError("BAD_REQUEST", `${name} takes filters`);
  return value;
}

/**
 * Rejects a filter with keys the model doesn't offer, or values they can't take, even when
 * there is nothing to match.
 */
function checkWhere(where: Where, keys: ReadonlyMap<string, FilterKey>, inLogical = false) {
  for (const [name, value] of Object.entries(where)) {
    if (name === "AND" || name === "OR" || name === "NOT") {
      for (const item of Array.isArray(value) ? value : [value]) {
        checkWhere(whereOf(item, name), keys, true);
      }
      continue;
    }
    const key = keys.get(name);
    if (!key) throw new ContentQueryError("BAD_REQUEST", `Unknown filter "${name}"`);
    if (value === undefined || value === null) continue;
    if ("components" in key) {
      const filter = whereOf(value, name);
      if (key.components.size === 1) {
        for (const componentKeys of key.components.values()) checkWhere(filter, componentKeys);
        continue;
      }
      for (const [component, nested] of Object.entries(filter)) {
        const componentKeys = key.components.get(component);
        if (!componentKeys) {
          throw new ContentQueryError("BAD_REQUEST", `${name} has no component "${component}"`);
        }
        if (nested !== undefined && nested !== null) {
          checkWhere(whereOf(nested, `${name}.${component}`), componentKeys);
        }
      }
    } else if (key.op === "similar") {
      if (inLogical) {
        throw new ContentQueryError("BAD_REQUEST", `${name} can't be inside AND, OR or NOT`);
      }
      const request = parseSimilar(value);
      if ("error" in request) throw new ContentQueryError("BAD_REQUEST", request.error);
    } else if (key.op === "search") {
      if (typeof value !== "string")
        throw new ContentQueryError("BAD_REQUEST", `${name} takes text`);
      if (searchWords(value).length > MAX_SEARCH_WORDS) {
        throw new ContentQueryError(
          "BAD_REQUEST",
          `${name} takes at most ${MAX_SEARCH_WORDS} words`,
        );
      }
    } else if (LENGTH_OPS[key.op] && !Number.isInteger(value)) {
      throw new ContentQueryError("BAD_REQUEST", `${name} takes a whole number`);
    }
  }
}

/** Whether `data`, an entry's or a component's, matches `where`; system keys read `view`. */
function matches(
  data: ApiData,
  where: Where,
  keys: ReadonlyMap<string, FilterKey>,
  view: EntryView | null,
): boolean {
  for (const [name, expected] of Object.entries(where)) {
    if (expected === undefined) continue;
    if (name === "AND" || name === "OR" || name === "NOT") {
      const nested = (Array.isArray(expected) ? expected : [expected]).filter(isWhere);
      const results = nested.map((item) => matches(data, item, keys, view));
      if (name === "AND" && !results.every(Boolean)) return false;
      if (name === "OR" && !results.some(Boolean)) return false;
      if (name === "NOT" && results.some(Boolean)) return false;
      continue;
    }
    const key = keys.get(name);
    if (!key) throw new ContentQueryError("BAD_REQUEST", `Unknown filter "${name}"`);
    if (!satisfies(key, data, expected, view)) return false;
  }
  return true;
}

function satisfies(
  key: FilterKey,
  data: ApiData,
  expected: unknown,
  view: EntryView | null,
): boolean {
  // `_similar` matched when it drove the lookup (`similarIds`).
  if (key.op === "similar") return true;
  if (key.op === "search") {
    return (
      typeof expected !== "string" ||
      matchesSearch(key.target.model, key.target.snapshot, data, expected)
    );
  }
  if ("components" in key) {
    const { components } = key;
    const actual = data[key.target.field.apiId] ?? null;
    if (key.op === "component") {
      return expected === null
        ? actual === null
        : isWhere(expected) && matchesComponent(actual, expected, components);
    }
    // A null filter filters nothing.
    if (!isWhere(expected)) return true;
    const filter: Where = expected;
    const items = Array.isArray(actual) ? actual : [];
    const hit = (item: unknown) => matchesComponent(item, filter, components);
    if (key.op === "some") return items.some(hit);
    if (key.op === "every") return items.every(hit);
    return !items.some(hit);
  }
  const { target, op } = key;
  if (target.kind === "system") {
    return view !== null && test(op, systemValue(view, target.name), expected);
  }
  const actual = data[target.field.apiId] ?? null;
  if (target.field.type !== "richText") return test(op, actual, expected);
  const parsed = parseRichText(actual, { embeds: true });
  return test(op, "document" in parsed ? richTextToPlainText(parsed.document) : null, expected);
}

/**
 * Whether a component value is one `components` holds and matches `filter`. With several
 * components the filter names the ones it matches, each with its own filter; naming none
 * matches any component.
 */
function matchesComponent(
  item: unknown,
  filter: Where,
  components: ReadonlyMap<string, ReadonlyMap<string, FilterKey>>,
): boolean {
  if (!isComponentValue(item)) return false;
  const keys = components.get(item.component);
  if (!keys) return false;
  if (components.size === 1) return matches(item.data, filter, keys, null);
  const named = Object.values(filter).some((nested) => nested !== undefined && nested !== null);
  if (!named) return true;
  const nested = filter[item.component];
  return isWhere(nested) && matches(item.data, nested, keys, null);
}

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return String(a) < String(b) ? -1 : String(a) > String(b) ? 1 : 0;
}

function test(op: ValueOp, actual: unknown, expected: unknown): boolean {
  const list = Array.isArray(expected) ? expected : [expected];
  const text = typeof actual === "string" ? actual : null;
  const needle = typeof expected === "string" ? expected : "";
  const length = Array.isArray(actual) ? actual.length : 0;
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
    case "contains_i":
      return text?.toLowerCase().includes(needle.toLowerCase()) === true;
    case "not_contains_i":
      return text?.toLowerCase().includes(needle.toLowerCase()) !== true;
    case "starts_with_i":
      return text?.toLowerCase().startsWith(needle.toLowerCase()) === true;
    case "ends_with_i":
      return text?.toLowerCase().endsWith(needle.toLowerCase()) === true;
    case "contains_some":
      return Array.isArray(actual) && list.some((item) => actual.includes(item));
    case "contains_all":
      return Array.isArray(actual) && list.every((item) => actual.includes(item));
    case "contains_none":
      return !Array.isArray(actual) || !list.some((item) => actual.includes(item));
    // The value (an entry's ancestors, or terms) holds one of the subtree's ids.
    case "descendants_of":
      return (Array.isArray(actual) ? actual : [actual]).some((item) => list.includes(item));
    // A null count filters nothing.
    case "length":
      return expected === null || length === expected;
    case "length_gt":
      return expected === null || (typeof expected === "number" && length > expected);
    case "length_lt":
      return expected === null || (typeof expected === "number" && length < expected);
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
