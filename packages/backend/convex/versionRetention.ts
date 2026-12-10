import { v } from "convex/values";
import { internal } from "./_generated/api";
import { internalMutation } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";

/**
 * Version retention (PUB-03, docs/PUBLISHING.md): how long an environment keeps the versions
 * every publish records. Unlimited by default; with a retention set, an hourly cron deletes
 * versions older than it. Live content is never touched: only the history of past publishes.
 */

/** The longest retention that can be set: 100 years. */
const MAX_DAYS = 36_500;
/** Versions deleted per run; a run with more to delete schedules the next. */
const PRUNE_BATCH = 200;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The environment's retention in days; null keeps versions forever. */
export const get = query({
  args: { environmentId: v.id("environments") },
  returns: v.object({ days: v.union(v.number(), v.null()) }),
  handler: async (ctx, { environmentId }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "settings:read");
    return { days: environment.versionRetentionDays ?? null };
  },
});

/** Sets the retention (whole days, 1 to 36,500) or, with null, keeps versions forever. */
export const set = mutation({
  args: { environmentId: v.id("environments"), days: v.union(v.number(), v.null()) },
  returns: v.null(),
  handler: async (ctx, { environmentId, days }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_DAYS)) {
      fail("VALIDATION_FAILED", `Keep versions for 1 to ${MAX_DAYS.toLocaleString("en")} days`);
    }
    await ctx.db.patch(environmentId, { versionRetentionDays: days ?? undefined });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId,
      actorId: userId,
      action: "versions.retention",
      targetType: "environment",
      targetId: environmentId,
      details: { days },
    });
    if (days !== null) {
      await ctx.scheduler.runAfter(0, internal.versionRetention.pruneEnvironment, {
        environmentId,
      });
    }
    return null;
  },
});

/** Starts a prune of every environment with a retention (crons.ts). */
export const prune = internalMutation({
  args: {},
  returns: v.null(),
  handler: async (ctx) => {
    for await (const environment of ctx.db.query("environments")) {
      if (environment.versionRetentionDays === undefined) continue;
      await ctx.scheduler.runAfter(0, internal.versionRetention.pruneEnvironment, {
        environmentId: environment._id,
      });
    }
    return null;
  },
});

/** Deletes a batch of the environment's versions past its retention, oldest first. */
export const pruneEnvironment = internalMutation({
  args: { environmentId: v.id("environments") },
  returns: v.null(),
  handler: async (ctx, { environmentId }) => {
    const environment = await ctx.db.get(environmentId);
    const days = environment?.versionRetentionDays;
    if (days === undefined) return null;
    const cutoff = Date.now() - days * DAY_MS;
    const rows = await ctx.db
      .query("entryVersions")
      .withIndex("by_environment", (q) =>
        q.eq("environmentId", environmentId).lt("_creationTime", cutoff),
      )
      .take(PRUNE_BATCH);
    for (const row of rows) await ctx.db.delete(row._id);
    if (rows.length === PRUNE_BATCH) {
      await ctx.scheduler.runAfter(0, internal.versionRetention.pruneEnvironment, {
        environmentId,
      });
    }
    return null;
  },
});
