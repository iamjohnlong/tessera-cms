import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { requireUserId } from "./lib/auth";
import { fail } from "./lib/errors";

/** The caller's starred entries in an environment, newest first. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(v.id("entries")),
  handler: async (ctx, { environmentId }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const rows = await ctx.db
      .query("favorites")
      .withIndex("by_user_environment", (q) =>
        q.eq("userId", userId).eq("environmentId", environmentId),
      )
      .order("desc")
      .take(50);
    // Trashed entries don't show (lib/trash.ts); their stars come back with them.
    const entries = await Promise.all(rows.map((row) => ctx.db.get(row.entryId)));
    return rows
      .filter((_, index) => entries[index]?.deletedAt === undefined)
      .map((row) => row.entryId);
  },
});

/** Stars or unstars an entry for the caller; returns whether it's starred now. */
export const toggle = mutation({
  args: { entryId: v.id("entries") },
  returns: v.boolean(),
  handler: async (ctx, { entryId }) => {
    const userId = await requireUserId(ctx);
    const entry = await ctx.db.get(entryId);
    if (!entry) fail("NOT_FOUND", "Entry not found");
    await requirePermission(ctx, entry.projectId, "content:read");
    const existing = await ctx.db
      .query("favorites")
      .withIndex("by_user_entry", (q) => q.eq("userId", userId).eq("entryId", entryId))
      .unique();
    if (existing) {
      await ctx.db.delete(existing._id);
      return false;
    }
    await ctx.db.insert("favorites", { userId, environmentId: entry.environmentId, entryId });
    return true;
  },
});
