import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { normalizeTag } from "./lib/assetLibrary";
import { type AssetFilters, assetFiltersV } from "./lib/assetsSchema";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";

/**
 * Saved searches of the asset library (AST-04, docs/ASSETS.md): a name for a filter state
 * (folder, tags, type, text, upload dates). Personal ones are seen by their owner only; shared
 * ones by everyone in the project, and changed by their owner or anyone who may edit assets.
 */

const MAX_NAME_LENGTH = 64;
const MAX_PER_ENVIRONMENT = 200;

const searchV = v.object({
  _id: v.id("assetSearches"),
  name: v.string(),
  shared: v.boolean(),
  mine: v.boolean(),
  filters: assetFiltersV,
});

async function environmentOf(ctx: QueryCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

/** Filters as stored: trimmed text, normalized tags, a folder of the environment. */
async function cleanFilters(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
  filters: AssetFilters,
): Promise<AssetFilters> {
  const { folderId, tags, kind, text, from, to } = filters;
  if (folderId && folderId !== "root") {
    const folder = await ctx.db.get(folderId);
    if (!folder || folder.environmentId !== environmentId) fail("NOT_FOUND", "Folder not found");
  }
  const cleanText = text?.trim().slice(0, 200);
  return {
    ...(folderId ? { folderId } : {}),
    ...(tags?.length ? { tags: [...new Set(tags.map(normalizeTag))] } : {}),
    ...(kind ? { kind } : {}),
    ...(cleanText ? { text: cleanText } : {}),
    ...(from !== undefined ? { from } : {}),
    ...(to !== undefined ? { to } : {}),
  };
}

function checkName(name: string) {
  const trimmed = name.trim();
  if (!trimmed || trimmed.length > MAX_NAME_LENGTH) {
    fail("VALIDATION_FAILED", `A name has 1 to ${MAX_NAME_LENGTH} characters`, { field: "name" });
  }
  return trimmed;
}

/** The caller's own saved searches and the shared ones, by name. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(searchV),
  handler: async (ctx, { environmentId }) => {
    const environment = await environmentOf(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const rows = await ctx.db
      .query("assetSearches")
      .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
      .take(MAX_PER_ENVIRONMENT);
    return rows
      .filter((row) => row.shared || row.ownerId === userId)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((row) => ({
        _id: row._id,
        name: row.name,
        shared: row.shared,
        mine: row.ownerId === userId,
        filters: row.filters,
      }));
  },
});

export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    name: v.string(),
    shared: v.boolean(),
    filters: assetFiltersV,
  },
  returns: v.id("assetSearches"),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    if (args.shared) await requirePermission(ctx, environment.projectId, "content:update");
    const existing = await ctx.db
      .query("assetSearches")
      .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
      .take(MAX_PER_ENVIRONMENT);
    if (existing.length >= MAX_PER_ENVIRONMENT) {
      fail(
        "VALIDATION_FAILED",
        `An environment keeps at most ${MAX_PER_ENVIRONMENT} saved searches`,
      );
    }
    return await ctx.db.insert("assetSearches", {
      projectId: environment.projectId,
      environmentId: environment._id,
      name: checkName(args.name),
      ownerId: userId,
      shared: args.shared,
      filters: await cleanFilters(ctx, environment._id, args.filters),
    });
  },
});

/** The search, when the caller may change it: their own, or a shared one they may edit assets. */
async function editableSearch(ctx: QueryCtx, searchId: Id<"assetSearches">) {
  const search = await ctx.db.get(searchId);
  if (!search) fail("NOT_FOUND", "Saved search not found");
  const { userId } = await requirePermission(ctx, search.projectId, "content:read");
  if (search.ownerId !== userId) {
    if (!search.shared) fail("NOT_FOUND", "Saved search not found");
    await requirePermission(ctx, search.projectId, "content:update");
  }
  return search;
}

/** Renames a saved search, shares or unshares it, or saves new filters into it. */
export const update = mutation({
  args: {
    searchId: v.id("assetSearches"),
    name: v.optional(v.string()),
    shared: v.optional(v.boolean()),
    filters: v.optional(assetFiltersV),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const search = await editableSearch(ctx, args.searchId);
    if (args.shared) await requirePermission(ctx, search.projectId, "content:update");
    await ctx.db.patch(search._id, {
      ...(args.name !== undefined ? { name: checkName(args.name) } : {}),
      ...(args.shared !== undefined ? { shared: args.shared } : {}),
      ...(args.filters
        ? { filters: await cleanFilters(ctx, search.environmentId, args.filters) }
        : {}),
    });
    return null;
  },
});

export const remove = mutation({
  args: { searchId: v.id("assetSearches") },
  returns: v.null(),
  handler: async (ctx, { searchId }) => {
    const search = await editableSearch(ctx, searchId);
    await ctx.db.delete(search._id);
    return null;
  },
});
