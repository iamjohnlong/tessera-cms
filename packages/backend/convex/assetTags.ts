import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { normalizeTag, setAssetTags } from "./lib/assetLibrary";
import { recordAssetChange } from "./lib/changes";
import { fail } from "./lib/errors";

/**
 * Asset tags (AST-04, docs/ASSETS.md): free-form, many per asset. Tags exist through the assets
 * that carry them; `assets.update` and `assets.tagMany` set them.
 */

/** Links read to count tags; libraries with more show the most common among these. */
const SCAN_LIMIT = 4000;
/** Most assets one `remove` untags. */
const MAX_UNTAG = 500;

/** The environment's tags with how many assets carry each, most used first; `prefix` narrows. */
export const list = query({
  args: {
    environmentId: v.id("environments"),
    prefix: v.optional(v.string()),
    limit: v.optional(v.number()),
  },
  returns: v.array(v.object({ tag: v.string(), count: v.number() })),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    const prefix = args.prefix?.trim().toLowerCase() ?? "";
    const links = await ctx.db
      .query("assetTagLinks")
      .withIndex("by_env_tag", (q) =>
        prefix
          ? q.eq("environmentId", environment._id).gte("tag", prefix).lt("tag", `${prefix}\uffff`)
          : q.eq("environmentId", environment._id),
      )
      .take(SCAN_LIMIT);
    const counts = new Map<string, number>();
    for (const link of links) counts.set(link.tag, (counts.get(link.tag) ?? 0) + 1);
    return [...counts]
      .map(([tag, count]) => ({ tag, count }))
      .sort((a, b) => b.count - a.count || a.tag.localeCompare(b.tag))
      .slice(0, Math.min(Math.max(args.limit ?? 50, 1), 200));
  },
});

/** Takes a tag off every asset of the environment that carries it. */
export const remove = mutation({
  args: { environmentId: v.id("environments"), tag: v.string() },
  returns: v.object({ untagged: v.number() }),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:update");
    const tag = normalizeTag(args.tag);
    const links = await ctx.db
      .query("assetTagLinks")
      .withIndex("by_env_tag", (q) => q.eq("environmentId", environment._id).eq("tag", tag))
      .take(MAX_UNTAG);
    for (const link of links) {
      const asset = await ctx.db.get(link.assetId);
      if (!asset) {
        await ctx.db.delete(link._id);
        continue;
      }
      await setAssetTags(
        ctx,
        asset,
        (asset.tags ?? []).filter((candidate) => candidate !== tag),
      );
      await recordAssetChange(ctx, {
        environmentId: asset.environmentId,
        assetId: asset._id,
        action: "update",
      });
    }
    return { untagged: links.length };
  },
});
