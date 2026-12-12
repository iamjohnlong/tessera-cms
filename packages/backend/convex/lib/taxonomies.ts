import {
  type ApiData,
  checkTaxonomyValue,
  type EntryIssue,
  type FieldDef,
  MAX_HIERARCHY_DEPTH,
  type ModelDef,
  type TaxonomyTermInfo,
  taxonomyTermIds,
  taxonomyWithinValues,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import type { FilterKey, QueryScope, Where } from "./contentQuery";

/**
 * Taxonomy terms (MOD-07, docs/TAXONOMIES.md): lookups, the checks entry writes run on taxonomy
 * values, and the extra `fieldIndex` rows that make `_descendants_of` one indexed equality.
 */

/** The most terms one taxonomy holds; reading a whole tree stays inside a query's limits. */
export const MAX_TERMS = 5000;

type Ctx = QueryCtx | MutationCtx;
type TermRow = Doc<"taxonomyTerms">;

/** A term a taxonomy field may take, with its name and path (`Parent › Child`) in a locale. */
export interface TermChoice {
  id: string;
  apiId: string;
  name: string;
  path: string;
}

/**
 * The terms a taxonomy field may take (its taxonomy, its leaf-only and subtree rules), named in
 * `locale`. No access checks: AI tag suggestions and the Tagger agent check access themselves.
 */
export async function fieldTermChoices(
  ctx: Ctx,
  environmentId: Id<"environments">,
  field: FieldDef,
  locale: string,
): Promise<TermChoice[]> {
  const taxonomyId = field.config?.taxonomyId;
  if (field.type !== "taxonomy" || !taxonomyId) return [];
  const rows = await ctx.db
    .query("taxonomyTerms")
    .withIndex("by_taxonomy_parent", (q) =>
      q.eq("environmentId", environmentId).eq("taxonomyId", taxonomyId),
    )
    .take(MAX_TERMS);
  const byId = new Map(rows.map((row) => [row.termId, row]));
  const parents = new Set(rows.map((row) => row.parentId));
  const nameOf = (row: TermRow) => row.names?.[locale] ?? row.name;
  const { leafOnly, rootTermId } = field.config ?? {};
  return rows.flatMap((row) => {
    const chain: TermRow[] = [row];
    for (let parent = row.parentId; parent !== null && chain.length < 32; ) {
      const next = byId.get(parent);
      if (!next) break;
      chain.unshift(next);
      parent = next.parentId;
    }
    if (leafOnly && parents.has(row.termId)) return [];
    if (rootTermId && !chain.some((ancestor) => ancestor.termId === rootTermId)) return [];
    return [
      { id: row.termId, apiId: row.apiId, name: nameOf(row), path: chain.map(nameOf).join(" › ") },
    ];
  });
}

export async function getTerm(
  ctx: Ctx,
  environmentId: Id<"environments">,
  termId: string,
): Promise<TermRow | null> {
  return await ctx.db
    .query("taxonomyTerms")
    .withIndex("by_env_termId", (q) => q.eq("environmentId", environmentId).eq("termId", termId))
    .unique();
}

/** A term of `taxonomyId` named by apiId or by id; null when there's none. */
export async function findTerm(
  ctx: Ctx,
  environmentId: Id<"environments">,
  taxonomyId: string,
  ref: string,
): Promise<TermRow | null> {
  const byApiId = await ctx.db
    .query("taxonomyTerms")
    .withIndex("by_taxonomy_apiId", (q) =>
      q.eq("environmentId", environmentId).eq("taxonomyId", taxonomyId).eq("apiId", ref),
    )
    .unique();
  if (byApiId) return byApiId;
  const byId = await getTerm(ctx, environmentId, ref);
  return byId?.taxonomyId === taxonomyId ? byId : null;
}

/** The term's ancestors, root first. */
export async function termAncestors(ctx: Ctx, term: TermRow): Promise<TermRow[]> {
  const ancestors: TermRow[] = [];
  let parentId = term.parentId;
  while (parentId !== null && ancestors.length < MAX_HIERARCHY_DEPTH) {
    const parent = await getTerm(ctx, term.environmentId, parentId);
    if (!parent) break;
    ancestors.unshift(parent);
    parentId = parent.parentId;
  }
  return ancestors;
}

/** The children of a term (or the roots, for null), in order. */
export async function childTerms(
  ctx: Ctx,
  environmentId: Id<"environments">,
  taxonomyId: string,
  parentId: string | null,
): Promise<TermRow[]> {
  return await ctx.db
    .query("taxonomyTerms")
    .withIndex("by_taxonomy_parent", (q) =>
      q.eq("environmentId", environmentId).eq("taxonomyId", taxonomyId).eq("parentId", parentId),
    )
    .take(MAX_TERMS);
}

/** The term and every term below it, the term first. */
export async function subtreeTerms(ctx: Ctx, term: TermRow): Promise<TermRow[]> {
  const terms = [term];
  for (let index = 0; index < terms.length && terms.length <= MAX_TERMS; index++) {
    const current = terms[index] as TermRow;
    terms.push(...(await childTerms(ctx, term.environmentId, term.taxonomyId, current.termId)));
  }
  return terms;
}

/** What validation and indexing need to know about each of `termIds`; unknown ids are left out. */
export async function termLookup(
  ctx: Ctx,
  environmentId: Id<"environments">,
  termIds: readonly string[],
): Promise<Map<string, TaxonomyTermInfo>> {
  const lookup = new Map<string, TaxonomyTermInfo>();
  for (const id of new Set(termIds)) {
    const term = await getTerm(ctx, environmentId, id);
    if (!term) continue;
    const [ancestors, child] = await Promise.all([
      termAncestors(ctx, term),
      ctx.db
        .query("taxonomyTerms")
        .withIndex("by_taxonomy_parent", (q) =>
          q
            .eq("environmentId", environmentId)
            .eq("taxonomyId", term.taxonomyId)
            .eq("parentId", term.termId),
        )
        .first(),
    ]);
    lookup.set(id, {
      id,
      taxonomyId: term.taxonomyId,
      apiId: term.apiId,
      ancestorIds: ancestors.map((ancestor) => ancestor.termId),
      hasChildren: child !== null,
    });
  }
  return lookup;
}

/**
 * Checks the taxonomy fields of API data before an entry write: a term named by its apiId
 * becomes its id (so every API can take apiIds), then each term must be one the field allows.
 */
export async function resolveTaxonomyTerms(
  ctx: Ctx,
  model: ModelDef,
  environmentId: Id<"environments">,
  data: ApiData,
  /** Only these apiIds (an update's changed fields); every field when absent. */
  changed?: readonly string[],
): Promise<EntryIssue[]> {
  const issues: EntryIssue[] = [];
  for (const field of model.fields) {
    const value = data[field.apiId];
    const taxonomyId = field.config?.taxonomyId;
    if (field.type !== "taxonomy" || value === undefined || value === null || !taxonomyId) {
      continue;
    }
    if (changed && !changed.includes(field.apiId)) continue;
    const resolve = async (item: unknown) => {
      if (typeof item !== "string") return item;
      return (await findTerm(ctx, environmentId, taxonomyId, item))?.termId ?? item;
    };
    const resolved =
      field.list && Array.isArray(value)
        ? await Promise.all(value.map(resolve))
        : await resolve(value);
    data[field.apiId] = resolved;
    const lookup = await termLookup(ctx, environmentId, taxonomyTermIds(field, resolved));
    issues.push(...checkTaxonomyValue(field, resolved, lookup));
  }
  return issues;
}

/**
 * The `@` index rows of a filterable taxonomy field's value, beyond the term ids `indexValues`
 * gives: one per term and ancestor, so `_descendants_of` reads one index range.
 */
export async function taxonomyWithinRows(
  ctx: Ctx,
  environmentId: Id<"environments">,
  field: FieldDef,
  storedValue: unknown,
): Promise<string[]> {
  if (field.type !== "taxonomy" || !field.filterable) return [];
  const termIds = taxonomyTermIds(field, storedValue);
  if (termIds.length === 0) return [];
  return taxonomyWithinValues(termIds, await termLookup(ctx, environmentId, termIds));
}

/** Inserts the `@` rows of one document's taxonomy field (after its term id rows). */
export async function insertTaxonomyWithinRows(
  ctx: MutationCtx,
  doc: Doc<"entryDocuments">,
  field: FieldDef,
): Promise<void> {
  for (const value of await taxonomyWithinRows(ctx, doc.environmentId, field, doc.data[field.id])) {
    await ctx.db.insert("fieldIndex", {
      environmentId: doc.environmentId,
      modelId: doc.modelId,
      stage: doc.stage,
      locale: doc.locale,
      fieldId: field.id,
      value,
      entryId: doc.entryId,
    });
  }
}

const isWhere = (value: unknown): value is Where =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/**
 * A where filter with its taxonomy values resolved: terms named by apiId (or id) become term
 * ids, and a `_descendants_of` term becomes the ids of its subtree, the term first. Unknown terms
 * stay as given and match nothing. Recurses into AND, OR, NOT and component filters.
 */
export async function resolveTaxonomyWhere(
  scope: QueryScope,
  keys: ReadonlyMap<string, FilterKey>,
  where: Where,
): Promise<Where> {
  const environmentId = scope.environment._id;
  const resolved: Where = {};
  for (const [name, value] of Object.entries(where)) {
    if (name === "AND" || name === "OR" || name === "NOT") {
      resolved[name] = Array.isArray(value)
        ? await Promise.all(
            value.map((item) => (isWhere(item) ? resolveTaxonomyWhere(scope, keys, item) : item)),
          )
        : isWhere(value)
          ? await resolveTaxonomyWhere(scope, keys, value)
          : value;
      continue;
    }
    const key = keys.get(name);
    // Component, reference and stage filters nest the filters of their components or models.
    if (key?.target.kind === "stages" && isWhere(value)) {
      resolved[name] = await resolveTaxonomyWhere(scope, key.target.keys, value);
      continue;
    }
    const members =
      key && "components" in key
        ? key.components
        : key && "references" in key
          ? key.references
          : null;
    if (members && isWhere(value)) {
      const [only] = [...members.values()];
      if (only && members.size === 1) {
        resolved[name] = await resolveTaxonomyWhere(scope, only, value);
        continue;
      }
      const nested: Where = {};
      for (const [member, filter] of Object.entries(value)) {
        const memberKeys = members.get(member);
        nested[member] =
          memberKeys && isWhere(filter)
            ? await resolveTaxonomyWhere(scope, memberKeys, filter)
            : filter;
      }
      resolved[name] = nested;
      continue;
    }
    const field = key?.target.kind === "field" ? key.target.field : null;
    const taxonomyId = field?.type === "taxonomy" ? field.config?.taxonomyId : undefined;
    if (!key || !taxonomyId || value === null || value === undefined) {
      resolved[name] = value;
      continue;
    }
    const termOf = (ref: unknown) =>
      typeof ref === "string" ? findTerm(scope.ctx, environmentId, taxonomyId, ref) : null;
    if (key.op === "descendants_of") {
      const term = await termOf(value);
      resolved[name] = term ? (await subtreeTerms(scope.ctx, term)).map((row) => row.termId) : [];
      continue;
    }
    const idOf = async (ref: unknown) => (await termOf(ref))?.termId ?? ref;
    resolved[name] = Array.isArray(value) ? await Promise.all(value.map(idOf)) : await idOf(value);
  }
  return resolved;
}
