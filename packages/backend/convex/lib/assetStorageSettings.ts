import type { Id } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";

/**
 * Whether a project keeps the location (GPS) in uploaded photos. Off unless a project chooses it
 * (Settings → Assets): locations are removed on upload by default (AST-02, docs/ASSETS.md).
 */
export async function keepsLocation(ctx: QueryCtx, projectId: Id<"projects">): Promise<boolean> {
  const settings = await ctx.db
    .query("assetSettings")
    .withIndex("by_project", (q) => q.eq("projectId", projectId))
    .unique();
  return settings?.keepLocation ?? false;
}
