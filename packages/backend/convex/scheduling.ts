import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { internalMutation, type QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { notifyPublishFailed } from "./lib/notify";
import {
  checkRunAt,
  type EntrySummary,
  entrySummaryV,
  jobCrashed,
  runErrorOf,
  runPlannedAction,
  scheduleEntryAction,
  summarizeEntries,
} from "./lib/publishing";
import { entryActionV, releaseStatusV, runErrorV, scheduleStatusV } from "./lib/publishingSchema";
import { loadSnapshot } from "./lib/snapshot";
import { usernamesOf } from "./lib/users";

/**
 * Scheduled publishing (PUB-04): publish or unpublish one entry at a set time. The scheduled
 * function is created in the same transaction as the row, runs through publishEntry /
 * unpublishEntry as the person who scheduled it (their permission is checked when it runs), and
 * records how it went: done, or failed with the write's error. Also the agenda the Studio's
 * Scheduled page and dashboard read: scheduled actions and releases together.
 */

async function loadSchedule(ctx: QueryCtx, scheduleId: Id<"scheduledActions">) {
  const schedule = await ctx.db.get(scheduleId);
  if (!schedule) fail("NOT_FOUND", "Scheduled action not found");
  return schedule;
}

/** Plans a publish or unpublish of the entry at `runAt` (ms since the epoch, UTC). */
export const schedule = mutation({
  args: {
    entryId: v.id("entries"),
    action: entryActionV,
    /** The stage to publish to or unpublish from; PUBLISHED by default. */
    stage: v.optional(v.string()),
    locales: v.optional(v.array(v.string())),
    runAt: v.number(),
    timezone: v.optional(v.string()),
  },
  returns: v.id("scheduledActions"),
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) fail("NOT_FOUND", "Entry not found");
    const environment = await ctx.db.get(entry.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, entry.projectId, "content:publish");
    return await scheduleEntryAction(ctx, {
      ...args,
      stage: args.stage ?? "PUBLISHED",
      environment,
      actorId: userId,
    });
  },
});

/** Moves a pending action to another time. */
export const reschedule = mutation({
  args: {
    scheduleId: v.id("scheduledActions"),
    runAt: v.number(),
    timezone: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const schedule = await loadSchedule(ctx, args.scheduleId);
    const { userId } = await requirePermission(ctx, schedule.projectId, "content:publish");
    if (schedule.status !== "pending") fail("CONFLICT", "This action has already run");
    checkRunAt(args.runAt);
    if (schedule.jobId) await ctx.scheduler.cancel(schedule.jobId);
    const jobId = await ctx.scheduler.runAt(args.runAt, internal.scheduling.run, {
      scheduleId: schedule._id,
    });
    await ctx.db.patch(schedule._id, {
      runAt: args.runAt,
      timezone: args.timezone,
      jobId,
      // Whoever moves it takes it over: it runs with their permission.
      createdBy: userId,
    });
    await audit(ctx, {
      projectId: schedule.projectId,
      environmentId: schedule.environmentId,
      actorId: userId,
      action: "schedule.update",
      targetType: "entry",
      targetId: schedule.entryId,
      details: { action: schedule.action, from: schedule.runAt, runAt: args.runAt },
    });
    return null;
  },
});

export const cancel = mutation({
  args: { scheduleId: v.id("scheduledActions") },
  returns: v.null(),
  handler: async (ctx, { scheduleId }) => {
    const schedule = await loadSchedule(ctx, scheduleId);
    const { userId } = await requirePermission(ctx, schedule.projectId, "content:publish");
    if (schedule.status !== "pending") fail("CONFLICT", "This action has already run");
    if (schedule.jobId) await ctx.scheduler.cancel(schedule.jobId);
    await ctx.db.patch(schedule._id, { status: "cancelled", finishedAt: Date.now() });
    await audit(ctx, {
      projectId: schedule.projectId,
      environmentId: schedule.environmentId,
      actorId: userId,
      action: "schedule.cancel",
      targetType: "entry",
      targetId: schedule.entryId,
      details: { action: schedule.action, runAt: schedule.runAt },
    });
    return null;
  },
});

/**
 * Runs a scheduled action. A failed check (permission, validation, uniqueness, a deleted entry)
 * writes nothing to the entry and is recorded on the row with the write's error.
 */
export const run = internalMutation({
  args: { scheduleId: v.id("scheduledActions") },
  returns: v.null(),
  handler: async (ctx, { scheduleId }) => {
    const schedule = await ctx.db.get(scheduleId);
    if (schedule?.status !== "pending") return null;
    const environment = await ctx.db.get(schedule.environmentId);
    if (!environment) return null;
    try {
      await runPlannedAction(ctx, {
        environment,
        actorId: schedule.createdBy,
        who: "The person who scheduled this",
        entryId: schedule.entryId,
        action: schedule.action,
        stage: schedule.stage,
        locales: schedule.locales,
      });
      await ctx.db.patch(scheduleId, { status: "done", finishedAt: Date.now() });
    } catch (caught) {
      const error = runErrorOf(caught);
      await ctx.db.patch(scheduleId, { status: "failed", error, finishedAt: Date.now() });
      await audit(ctx, {
        projectId: schedule.projectId,
        environmentId: schedule.environmentId,
        actorId: schedule.createdBy,
        action: "schedule.fail",
        targetType: "entry",
        targetId: schedule.entryId,
        details: { action: schedule.action, code: error.code, message: error.message },
      });
      // Notification emails (lib/notify.ts): tell whoever scheduled it.
      await notifyPublishFailed(ctx, {
        projectId: schedule.projectId,
        userId: schedule.createdBy,
        entryId: schedule.entryId,
        message: `Scheduled ${schedule.action} failed: ${error.message}`,
      });
    }
    return null;
  },
});

const scheduleItemV = v.object({
  kind: v.literal("schedule"),
  id: v.id("scheduledActions"),
  runAt: v.number(),
  timezone: v.optional(v.string()),
  status: scheduleStatusV,
  error: v.optional(runErrorV),
  action: entryActionV,
  stage: v.string(),
  locales: v.optional(v.array(v.string())),
  /** Null once the entry is deleted. */
  entry: v.union(entrySummaryV, v.null()),
  entryId: v.id("entries"),
  createdBy: v.union(v.string(), v.null()),
});

const releaseItemV = v.object({
  kind: v.literal("release"),
  id: v.id("releases"),
  runAt: v.number(),
  timezone: v.optional(v.string()),
  status: releaseStatusV,
  error: v.optional(runErrorV),
  name: v.string(),
  itemCount: v.number(),
});

const agendaItemV = v.union(scheduleItemV, releaseItemV);
type AgendaItem = Infer<typeof agendaItemV>;

/** Scheduled actions and releases as the agenda lists them, newest decisions applied. */
async function agendaOf(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  schedules: Doc<"scheduledActions">[],
  releases: Doc<"releases">[],
): Promise<AgendaItem[]> {
  const snapshot = await loadSnapshot(ctx, environment._id);
  const entries = await summarizeEntries(
    ctx,
    environment,
    snapshot,
    schedules.map((schedule) => schedule.entryId),
  );
  const names = await usernamesOf(
    ctx,
    schedules.map((schedule) => schedule.createdBy),
  );
  const items: AgendaItem[] = [];
  for (const schedule of schedules) {
    // A run that died outside the write checks (e.g. a limit) can't record why itself.
    const crashed = schedule.status === "pending" ? await jobCrashed(ctx, schedule.jobId) : null;
    const entry: EntrySummary | null = entries.get(schedule.entryId) ?? null;
    items.push({
      kind: "schedule",
      id: schedule._id,
      runAt: schedule.runAt,
      ...(schedule.timezone ? { timezone: schedule.timezone } : {}),
      status: crashed ? "failed" : schedule.status,
      ...(crashed
        ? { error: { code: "CRASHED", message: crashed } }
        : schedule.error
          ? { error: schedule.error }
          : {}),
      action: schedule.action,
      stage: schedule.stage,
      ...(schedule.locales ? { locales: schedule.locales } : {}),
      entry,
      entryId: schedule.entryId,
      createdBy: names.get(schedule.createdBy) ?? null,
    });
  }
  for (const release of releases) {
    if (release.runAt === undefined) continue;
    const crashed =
      release.status === "scheduled" || release.status === "running"
        ? await jobCrashed(ctx, release.jobId)
        : null;
    const itemCount = (
      await ctx.db
        .query("releaseItems")
        .withIndex("by_release", (q) => q.eq("releaseId", release._id))
        .take(1001)
    ).length;
    items.push({
      kind: "release",
      id: release._id,
      runAt: release.runAt,
      ...(release.timezone ? { timezone: release.timezone } : {}),
      status: crashed ? "failed" : release.status,
      ...(crashed
        ? { error: { code: "CRASHED", message: crashed } }
        : release.error
          ? { error: release.error }
          : {}),
      name: release.name,
      itemCount,
    });
  }
  return items;
}

const AGENDA_LIMIT = 100;

type AgendaFilter = "pending" | "completed" | "failed";
/** The statuses each agenda filter lists. */
const SCHEDULE_STATUSES: Record<AgendaFilter, Doc<"scheduledActions">["status"][]> = {
  pending: ["pending"],
  completed: ["done"],
  failed: ["failed"],
};
const RELEASE_STATUSES: Record<AgendaFilter, Doc<"releases">["status"][]> = {
  pending: ["scheduled", "running"],
  completed: ["done"],
  failed: ["failed", "partial"],
};

async function loadEnvironmentFor(ctx: QueryCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  await requirePermission(ctx, environment.projectId, "content:read");
  return environment;
}

/**
 * Scheduled work of the environment by outcome: pending (upcoming, soonest first), completed or
 * failed (latest first). At most 100 items.
 */
export const agenda = query({
  args: {
    environmentId: v.id("environments"),
    filter: v.union(v.literal("pending"), v.literal("completed"), v.literal("failed")),
    limit: v.optional(v.number()),
  },
  returns: v.array(agendaItemV),
  handler: async (ctx, { environmentId, filter, limit }) => {
    const environment = await loadEnvironmentFor(ctx, environmentId);
    const take = Math.min(Math.max(limit ?? AGENDA_LIMIT, 1), AGENDA_LIMIT);
    const order = filter === "pending" ? "asc" : "desc";
    const scheduleStatuses = SCHEDULE_STATUSES[filter];
    const releaseStatuses = RELEASE_STATUSES[filter];
    const schedules = (
      await Promise.all(
        scheduleStatuses.map((status) =>
          ctx.db
            .query("scheduledActions")
            .withIndex("by_env_status_runAt", (q) =>
              q.eq("environmentId", environmentId).eq("status", status),
            )
            .order(order)
            .take(take),
        ),
      )
    ).flat();
    const releases = (
      await Promise.all(
        releaseStatuses.map((status) =>
          ctx.db
            .query("releases")
            .withIndex("by_env_status_runAt", (q) =>
              q.eq("environmentId", environmentId).eq("status", status),
            )
            .order(order)
            .take(take),
        ),
      )
    ).flat();
    const items = await agendaOf(ctx, environment, schedules, releases);
    // A crashed run moved from pending to failed.
    const wanted = items.filter((item) =>
      item.kind === "schedule"
        ? SCHEDULE_STATUSES[filter].includes(item.status)
        : RELEASE_STATUSES[filter].includes(item.status),
    );
    wanted.sort((a, b) => (order === "asc" ? a.runAt - b.runAt : b.runAt - a.runAt));
    return wanted.slice(0, take);
  },
});

/** Everything scheduled, run or failed between `from` and `to`, for the calendar. */
export const calendar = query({
  args: { environmentId: v.id("environments"), from: v.number(), to: v.number() },
  returns: v.array(agendaItemV),
  handler: async (ctx, { environmentId, from, to }) => {
    const environment = await loadEnvironmentFor(ctx, environmentId);
    const schedules = await ctx.db
      .query("scheduledActions")
      .withIndex("by_env_runAt", (q) =>
        q.eq("environmentId", environmentId).gte("runAt", from).lt("runAt", to),
      )
      .take(500);
    const releases = await ctx.db
      .query("releases")
      .withIndex("by_env_runAt", (q) =>
        q.eq("environmentId", environmentId).gte("runAt", from).lt("runAt", to),
      )
      .take(200);
    const items = await agendaOf(
      ctx,
      environment,
      schedules.filter((schedule) => schedule.status !== "cancelled"),
      releases,
    );
    return items.sort((a, b) => a.runAt - b.runAt);
  },
});

/** The entry's pending scheduled actions, soonest first, and the releases it's waiting in. */
export const forEntry = query({
  args: { entryId: v.id("entries") },
  returns: v.object({
    schedules: v.array(scheduleItemV),
    releases: v.array(
      v.object({
        id: v.id("releases"),
        itemId: v.id("releaseItems"),
        name: v.string(),
        status: releaseStatusV,
        runAt: v.optional(v.number()),
        action: entryActionV,
        stage: v.string(),
        locales: v.optional(v.array(v.string())),
      }),
    ),
  }),
  handler: async (ctx, { entryId }) => {
    const entry = await ctx.db.get(entryId);
    if (!entry) return { schedules: [], releases: [] };
    const environment = await loadEnvironmentFor(ctx, entry.environmentId);
    const pending = await ctx.db
      .query("scheduledActions")
      .withIndex("by_entry_status", (q) => q.eq("entryId", entryId).eq("status", "pending"))
      .take(50);
    const items = await agendaOf(ctx, environment, pending, []);
    const releases = [];
    for (const item of await ctx.db
      .query("releaseItems")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .take(50)) {
      const release = await ctx.db.get(item.releaseId);
      if (!release || (release.status !== "open" && release.status !== "scheduled")) continue;
      releases.push({
        id: release._id,
        itemId: item._id,
        name: release.name,
        status: release.status,
        ...(release.runAt !== undefined ? { runAt: release.runAt } : {}),
        action: item.action,
        stage: item.stage,
        ...(item.locales ? { locales: item.locales } : {}),
      });
    }
    return {
      schedules: items.filter((item) => item.kind === "schedule").sort((a, b) => a.runAt - b.runAt),
      releases,
    };
  },
});
