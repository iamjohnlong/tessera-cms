import type { Value } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";

/**
 * The activity feed (COL-06, docs/COLLABORATION.md): the write side. Rows land in `activity`
 * from three places:
 * - `audit()` (lib/audit.ts) for every entry action in `FROM_AUDIT`: create, publish, workflow
 *   moves, schedules, agent approvals and the rest;
 * - draft saves (`recordEdit`, hooked into lib/entryWrites.ts `updateDraft`), which aren't audited;
 * - comments and tasks (convex/comments.ts, convex/tasks.ts).
 *
 * Why a table of its own instead of reading the audit log: audit rows can't be found by entry or
 * model through an index (the log is indexed by project, action, actor and target type only),
 * draft saves aren't audited (autosave would flood it), and comments aren't either. Rows here are
 * indexed by entry, by (environment, model) and by environment, newest first, and consecutive
 * saves are grouped as they're written, so a timeline is one index range.
 */

/** Saves (and agent approvals) closer together than this, by the same person, share a row. */
export const GROUP_IDLE_MS = 30 * 60 * 1000;

/** Actions whose consecutive repeats (same person, same entry) are counted on one row. */
export const GROUPED: Partial<Record<string, true>> = {
  "entry.edit": true,
  // Agent changes (lib/agentChanges.ts): a run of agent saves is one row.
  "entry.agentEdit": true,
  "agent.approve": true,
  "agent.reject": true,
};

/** List-valued details that grouping merges: the locales edited, the fields approved. */
const MERGED_LISTS = ["locales", "fields"] as const;

/** The audit actions on entries that show in the feed. */
const FROM_AUDIT: Partial<Record<string, true>> = {
  "entry.create": true,
  "entry.publish": true,
  "entry.unpublish": true,
  "entry.delete": true,
  "entry.restore": true,
  "entry.restoreVersion": true,
  "entry.duplicate": true,
  "entry.copy": true,
  "entry.transition": true,
  "entry.move": true,
  "schedule.create": true,
  "schedule.update": true,
  "schedule.cancel": true,
  "schedule.fail": true,
  "agent.approve": true,
  "variant.publish": true,
  "variant.unpublish": true,
  "variant.delete": true,
  "agent.reject": true,
  "entry.agentEdit": true,
  "entry.agentUndo": true,
};

type Details = Record<string, Value>;

export interface ActivityInput {
  projectId: Id<"projects">;
  environmentId: Id<"environments">;
  entryId?: Id<"entries"> | undefined;
  modelId?: string | undefined;
  actorId: string;
  action: string;
  details?: Details | undefined;
  subjectId?: string | undefined;
  /** When it happened; now unless the backfill replays the past (convex/activityBackfill.ts). */
  at?: number | undefined;
  /**
   * What it came from (`audit:<id>`, `comment:<id>`, `publish:<entry>:<stage>:<revision>`):
   * each source is recorded once, live or by the backfill (`activitySources`).
   */
  sourceKey?: string | undefined;
}

function mergeDetails(before: Details | undefined, after: Details | undefined): Details {
  const merged: Details = { ...before, ...after };
  for (const key of MERGED_LISTS) {
    const values = [before?.[key], after?.[key]].flatMap((value) =>
      Array.isArray(value) ? value : [],
    );
    if (values.length > 0) merged[key] = [...new Set(values.map(String))];
  }
  return merged;
}

/**
 * Adds a row, or counts it on the entry's previous row when it repeats that one (`GROUPED`).
 * A source already recorded adds nothing.
 */
export async function recordActivity(ctx: MutationCtx, input: ActivityInput): Promise<void> {
  const { sourceKey } = input;
  if (sourceKey) {
    const seen = await ctx.db
      .query("activitySources")
      .withIndex("by_key", (q) => q.eq("key", sourceKey))
      .first();
    if (seen) return;
    await ctx.db.insert("activitySources", { key: sourceKey });
  }
  const now = input.at ?? Date.now();
  const { entryId } = input;
  if (entryId && GROUPED[input.action]) {
    const latest = await ctx.db
      .query("activity")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId).lte("at", now))
      .order("desc")
      .first();
    if (
      latest &&
      latest.action === input.action &&
      latest.actorId === input.actorId &&
      now - latest.at < GROUP_IDLE_MS
    ) {
      await ctx.db.patch(latest._id, {
        count: latest.count + 1,
        at: now,
        details: mergeDetails(latest.details, input.details),
      });
      return;
    }
  }
  await ctx.db.insert("activity", {
    projectId: input.projectId,
    environmentId: input.environmentId,
    ...(entryId ? { entryId } : {}),
    ...(input.modelId ? { modelId: input.modelId } : {}),
    actorId: input.actorId,
    action: input.action,
    ...(input.details ? { details: input.details } : {}),
    count: 1,
    at: now,
    ...(input.subjectId ? { subjectId: input.subjectId } : {}),
  });
}

/** A draft save (lib/entryWrites.ts `updateDraft`). */
export async function recordEdit(
  ctx: MutationCtx,
  args: { entry: Doc<"entries">; locale: string; actorId: string },
): Promise<void> {
  await recordActivity(ctx, {
    projectId: args.entry.projectId,
    environmentId: args.entry.environmentId,
    entryId: args.entry._id,
    modelId: args.entry.modelId,
    actorId: args.actorId,
    action: "entry.edit",
    details: { locales: [args.locale] },
  });
}

const isDetails = (value: Value | undefined): value is Details =>
  typeof value === "object" &&
  value !== null &&
  !Array.isArray(value) &&
  !(value instanceof ArrayBuffer);

/**
 * Feeds an audited entry action into the feed (lib/audit.ts `audit`, and the backfill with the
 * audit row's id and time). A publish is keyed by its revision, so the backfill's publishes
 * from entry versions don't repeat it.
 */
export async function activityFromAudit(
  ctx: MutationCtx,
  row: {
    projectId: Id<"projects">;
    environmentId?: Id<"environments"> | undefined;
    actorId: string;
    action: string;
    targetType: string;
    targetId: string;
    details?: Value | undefined;
  },
  source: { id: Id<"auditLog">; at?: number },
): Promise<void> {
  if (row.targetType !== "entry" || !row.environmentId || !FROM_AUDIT[row.action]) return;
  const entryId = ctx.db.normalizeId("entries", row.targetId);
  const entry = entryId ? await ctx.db.get(entryId) : null;
  if (!entryId || !entry) return;
  const audited = isDetails(row.details) ? row.details : {};
  // Approvals are audited per field; grouped rows list the fields.
  const details: Details =
    row.action === "agent.approve"
      ? {
          agent: audited.agent ?? null,
          fields: typeof audited.field === "string" ? [audited.field] : [],
        }
      : audited;
  await recordActivity(ctx, {
    projectId: row.projectId,
    environmentId: row.environmentId,
    entryId,
    modelId: entry.modelId,
    actorId: row.actorId,
    action: row.action,
    details,
    at: source.at,
    sourceKey:
      row.action === "entry.publish" && typeof audited.revision === "number"
        ? publishKey(entryId, String(audited.stage ?? ""), audited.revision)
        : `audit:${source.id}`,
  });
}

/** The source key of one publish: an entry's revision in a stage. */
export const publishKey = (entryId: Id<"entries">, stage: string, revision: number) =>
  `publish:${entryId}:${stage}:${revision}`;

/** A comment (or reply) on its entry's timeline; live (convex/comments.ts) and in the backfill. */
export async function commentActivity(
  ctx: MutationCtx,
  comment: Doc<"comments">,
  entry: Doc<"entries">,
): Promise<void> {
  const { body } = comment;
  await recordActivity(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    entryId: entry._id,
    modelId: entry.modelId,
    actorId: comment.authorId,
    action: "comment.add",
    details: {
      excerpt: body.length > 140 ? `${body.slice(0, 140)}…` : body,
      reply: comment.parentId !== undefined,
      ...(comment.field ? { field: comment.field } : {}),
    },
    subjectId: comment._id,
    at: comment._creationTime,
    sourceKey: `comment:${comment._id}`,
  });
}

/** Deletes the rows about a comment or task that's gone. */
export async function forgetActivity(ctx: MutationCtx, subjectId: string): Promise<void> {
  const rows = await ctx.db
    .query("activity")
    .withIndex("by_subject", (q) => q.eq("subjectId", subjectId))
    .take(100);
  for (const row of rows) await ctx.db.delete(row._id);
}
