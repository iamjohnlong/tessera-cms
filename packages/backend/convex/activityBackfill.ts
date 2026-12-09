import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc } from "./_generated/dataModel";
import { internalMutation, type MutationCtx } from "./_generated/server";
import { activityFromAudit, commentActivity, publishKey, recordActivity } from "./lib/activity";

/**
 * The activity feed's one-off backfill (docs/COLLABORATION.md, "Upgrading"): fills `activity`
 * for content that existed before the feed, from the audit log (entry actions), comments and
 * entry versions (publishes the audit log doesn't have), with their original times. Each source
 * goes through the same functions as the live hooks and is recorded once (`activitySources`),
 * so running it again adds nothing. Draft saves before the feed aren't replayed.
 *
 *   npx convex run activityBackfill:start
 */

const AUDIT_BATCH = 200;
const ENTRY_BATCH = 50;
/** A row the live hook wrote before sources were keyed matches within this much time. */
const SAME_MOMENT_MS = 5000;

const phaseV = v.union(v.literal("audit"), v.literal("entries"));

/** Starts a backfill run for every environment; returns how many. */
export const start = internalMutation({
  args: {},
  returns: v.number(),
  handler: async (ctx) => {
    const environments = await ctx.db.query("environments").take(1000);
    for (const environment of environments) {
      await ctx.scheduler.runAfter(0, internal.activityBackfill.run, {
        environmentId: environment._id,
        phase: "audit",
        cursor: null,
      });
    }
    return environments.length;
  },
});

/** Whether the feed has this action on the entry at that moment already (written live). */
async function alreadyThere(
  ctx: MutationCtx,
  row: { entryId: Doc<"entries">["_id"]; action: string; actorId: string; at: number },
) {
  const near = await ctx.db
    .query("activity")
    .withIndex("by_entry", (q) =>
      q
        .eq("entryId", row.entryId)
        .gte("at", row.at - SAME_MOMENT_MS)
        .lte("at", row.at + SAME_MOMENT_MS),
    )
    .take(20);
  return near.some((other) => other.action === row.action && other.actorId === row.actorId);
}

/** One batch of an environment's backfill; schedules the next until both phases are done. */
export const run = internalMutation({
  args: {
    environmentId: v.id("environments"),
    phase: phaseV,
    cursor: v.union(v.string(), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, { environmentId, phase, cursor }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) return null;
    if (phase === "audit") {
      const page = await ctx.db
        .query("auditLog")
        .withIndex("by_project", (q) => q.eq("projectId", environment.projectId))
        .paginate({ numItems: AUDIT_BATCH, cursor });
      for (const row of page.page) {
        if (row.environmentId !== environmentId || row.targetType !== "entry") continue;
        const entryId = ctx.db.normalizeId("entries", row.targetId);
        if (
          entryId &&
          (await alreadyThere(ctx, {
            entryId,
            action: row.action,
            actorId: row.actorId,
            at: row._creationTime,
          }))
        ) {
          continue;
        }
        await activityFromAudit(ctx, row, { id: row._id, at: row._creationTime });
      }
      await ctx.scheduler.runAfter(0, internal.activityBackfill.run, {
        environmentId,
        ...(page.isDone
          ? { phase: "entries" as const, cursor: null }
          : { phase: "audit" as const, cursor: page.continueCursor }),
      });
      return null;
    }

    const page = await ctx.db
      .query("entries")
      .withIndex("by_env_model", (q) => q.eq("environmentId", environmentId))
      .paginate({ numItems: ENTRY_BATCH, cursor });
    for (const entry of page.page) {
      const comments = await ctx.db
        .query("comments")
        .withIndex("by_entry", (q) => q.eq("entryId", entry._id))
        .take(1000);
      for (const comment of comments) {
        const live = await ctx.db
          .query("activity")
          .withIndex("by_subject", (q) => q.eq("subjectId", comment._id))
          .first();
        if (!live) await commentActivity(ctx, comment, entry);
      }
      // Publishes: one per (revision, stage), however many documents it copied.
      const versions = await ctx.db
        .query("entryVersions")
        .withIndex("by_entry_revision", (q) => q.eq("entryId", entry._id))
        .take(2000);
      const publishes = new Map<string, Doc<"entryVersions">[]>();
      for (const version of versions) {
        const key = publishKey(entry._id, version.stage, version.revision);
        publishes.set(key, [...(publishes.get(key) ?? []), version]);
      }
      for (const [key, docs] of publishes) {
        const [first] = docs;
        if (!first) continue;
        const at = Math.min(...docs.map((doc) => doc._creationTime));
        if (
          await alreadyThere(ctx, {
            entryId: entry._id,
            action: "entry.publish",
            actorId: first.createdBy,
            at,
          })
        ) {
          continue;
        }
        await recordActivity(ctx, {
          projectId: entry.projectId,
          environmentId,
          entryId: entry._id,
          modelId: entry.modelId,
          actorId: first.createdBy,
          action: "entry.publish",
          details: {
            stage: first.stage,
            locales: docs.map((doc) => doc.locale).filter((locale) => locale !== "*"),
            revision: first.revision,
          },
          at,
          sourceKey: key,
        });
      }
    }
    if (!page.isDone) {
      await ctx.scheduler.runAfter(0, internal.activityBackfill.run, {
        environmentId,
        phase: "entries",
        cursor: page.continueCursor,
      });
    }
    return null;
  },
});
