import type { SchemaSnapshot } from "@tessera-cms/core";
import { ConvexError, type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { permissionsOf } from "./access";
import { audit } from "./audit";
import { describeEntry, localeChain } from "./entryView";
import { publishEntry, unpublishEntry } from "./entryWrites";
import { fail } from "./errors";
import type { EntryActionKind, RunError } from "./publishingSchema";
import { assertCanPublishToStage } from "./stages";
import { TOKEN_ACTOR } from "./webhooks";

/**
 * Publishing later: scheduled publishes and unpublishes of one entry (`scheduledActions`,
 * convex/scheduling.ts) and releases, named groups of them that run together
 * (`releases` + `releaseItems`, convex/releases.ts). Both write through publishEntry and
 * unpublishEntry, as the person (or API token) who scheduled or ran them, whose permission is
 * checked when the work runs, not when it was planned.
 */

/** A ConvexError raised by the checks of a write, as it's stored; other errors are rethrown. */
export function runErrorOf(error: unknown): RunError {
  if (!(error instanceof ConvexError)) throw error;
  const data: unknown = error.data;
  if (typeof data === "object" && data !== null && "code" in data && "message" in data) {
    return {
      code: String(data.code),
      message: String(data.message),
      ...("details" in data && data.details !== undefined ? { details: data.details } : {}),
    };
  }
  return { code: "FAILED", message: String(data) };
}

/**
 * What `actorId` (a member, or `token:<id>`) may do in the environment's project now; null when
 * they can't act in it at all any more (removed, or the token was revoked or expired).
 */
export async function actorPermissions(
  ctx: QueryCtx | MutationCtx,
  environment: Doc<"environments">,
  actorId: string,
): Promise<readonly string[] | null> {
  if (!actorId.startsWith(TOKEN_ACTOR)) {
    return await permissionsOf(ctx, environment.projectId, actorId);
  }
  const tokenId = ctx.db.normalizeId("apiTokens", actorId.slice(TOKEN_ACTOR.length));
  const token = tokenId ? await ctx.db.get(tokenId) : null;
  // An MCP OAuth token's access part is short-lived and refreshed; work it scheduled runs while
  // its grant lasts (lib/oauth.ts).
  const expiresAt = token?.oauth?.refreshExpiresAt ?? token?.expiresAt;
  if (
    !token ||
    token.environmentId !== environment._id ||
    (expiresAt !== undefined && expiresAt <= Date.now())
  ) {
    return null;
  }
  return token.permissions;
}

export interface PlannedAction {
  entryId: Id<"entries">;
  action: EntryActionKind;
  /** The stage published to, or unpublished from. */
  stage: string;
  locales?: string[] | undefined;
}

/**
 * Publishes or unpublishes one entry as `actorId`, once they may still publish. Like the write
 * path itself, every check runs before anything is written, so a ConvexError leaves no trace.
 * `who` names the actor in the errors ("The person who scheduled this").
 */
export async function runPlannedAction(
  ctx: MutationCtx,
  args: PlannedAction & { environment: Doc<"environments">; actorId: string; who: string },
): Promise<void> {
  const { environment, actorId } = args;
  const entry = await ctx.db.get(args.entryId);
  if (!entry || entry.environmentId !== environment._id) {
    fail("NOT_FOUND", "The entry no longer exists");
  }
  const permissions = await actorPermissions(ctx, environment, actorId);
  if (!permissions) fail("FORBIDDEN", `${args.who} no longer has access to the project`);
  if (!permissions.includes("content:publish")) {
    fail("FORBIDDEN", `${args.who} is no longer allowed to publish (content:publish)`);
  }
  const target = { entry, environment, userId: actorId, locales: args.locales };
  if (args.action === "publish") {
    await publishEntry(ctx, { ...target, toStage: args.stage });
  } else {
    await unpublishEntry(ctx, { ...target, fromStage: args.stage });
  }
}

/** Checks the target of a planned action: the stage and locales must exist. */
export function checkPlan(
  environment: Doc<"environments">,
  plan: { stage: string; locales?: string[] | undefined },
): void {
  if (plan.stage === "DRAFT" || !environment.stages.some((stage) => stage.apiId === plan.stage)) {
    fail("VALIDATION_FAILED", `Can't publish to or unpublish from stage "${plan.stage}"`);
  }
  if (plan.locales?.length === 0) fail("VALIDATION_FAILED", "Choose at least one locale");
  for (const locale of plan.locales ?? []) {
    if (!environment.locales.some((candidate) => candidate.code === locale)) {
      fail("VALIDATION_FAILED", `Locale "${locale}" isn't configured`);
    }
  }
}

/** Scheduled times must be ahead of now, and within ten years. */
export function checkRunAt(runAt: number, now = Date.now()): void {
  if (!Number.isFinite(runAt) || runAt <= now) {
    fail("VALIDATION_FAILED", "Choose a time in the future");
  }
  if (runAt > now + 10 * 365 * 24 * 60 * 60 * 1000) {
    fail("VALIDATION_FAILED", "Choose a time within the next ten years");
  }
}

/**
 * Whether the scheduled function behind pending work died without recording why (an error that
 * isn't a write check, e.g. a transaction limit): its row would otherwise wait forever.
 */
export async function jobCrashed(
  ctx: QueryCtx,
  jobId: Id<"_scheduled_functions"> | undefined,
): Promise<string | null> {
  if (!jobId) return null;
  const job = await ctx.db.system.get(jobId);
  return job?.state.kind === "failed" ? job.state.error : null;
}

export const entrySummaryV = v.object({
  id: v.id("entries"),
  title: v.union(v.string(), v.null()),
  modelApiId: v.string(),
  modelName: v.string(),
});
export type EntrySummary = Infer<typeof entrySummaryV>;

/**
 * What lists of scheduled work show for each entry: its draft title (in the default locale)
 * and model; entries that no longer exist are left out of the map.
 */
export async function summarizeEntries(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  snapshot: SchemaSnapshot,
  entryIds: Iterable<Id<"entries">>,
): Promise<Map<Id<"entries">, EntrySummary>> {
  const chain = localeChain(environment, environment.defaultLocale);
  const summaries = new Map<Id<"entries">, EntrySummary>();
  for (const entryId of new Set(entryIds)) {
    const entry = await ctx.db.get(entryId);
    if (!entry) continue;
    const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
    if (!model) continue;
    const view = await describeEntry(ctx, { entry, snapshot, stage: "DRAFT", chain });
    const titleField = model.fields.find((field) => field.id === model.titleFieldId);
    const title = titleField ? view?.data[titleField.apiId] : undefined;
    summaries.set(entryId, {
      id: entryId,
      title: typeof title === "string" && title.length > 0 ? title : null,
      modelApiId: model.apiId,
      modelName: model.displayName,
    });
  }
  return summaries;
}

/**
 * Plans a publish or unpublish of `entry` at `runAt`, run as `actorId`: the row and its scheduled
 * function are written together, so neither exists without the other.
 */
export async function scheduleEntryAction(
  ctx: MutationCtx,
  args: PlannedAction & {
    environment: Doc<"environments">;
    actorId: string;
    runAt: number;
    timezone?: string | undefined;
  },
): Promise<Id<"scheduledActions">> {
  const { environment } = args;
  const entry = await ctx.db.get(args.entryId);
  if (!entry || entry.environmentId !== environment._id) fail("NOT_FOUND", "Entry not found");
  checkPlan(environment, args);
  checkRunAt(args.runAt);
  await assertCanPublishToStage(ctx, {
    projectId: entry.projectId,
    userId: args.actorId,
    stage: args.stage,
  });
  const scheduleId = await ctx.db.insert("scheduledActions", {
    projectId: entry.projectId,
    environmentId: environment._id,
    entryId: entry._id,
    action: args.action,
    stage: args.stage,
    ...(args.locales ? { locales: args.locales } : {}),
    runAt: args.runAt,
    ...(args.timezone ? { timezone: args.timezone } : {}),
    status: "pending",
    createdBy: args.actorId,
  });
  const jobId = await ctx.scheduler.runAt(args.runAt, internal.scheduling.run, { scheduleId });
  await ctx.db.patch(scheduleId, { jobId });
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: environment._id,
    actorId: args.actorId,
    action: "schedule.create",
    targetType: "entry",
    targetId: entry._id,
    details: {
      action: args.action,
      stage: args.stage,
      runAt: args.runAt,
      ...(args.locales ? { locales: args.locales } : {}),
    },
  });
  return scheduleId;
}

/** Fails unless the release can start (again): not done, not running, with something to run. */
export async function assertRunnable(
  ctx: QueryCtx,
  release: Doc<"releases">,
  actorId: string,
): Promise<void> {
  if (release.status === "done") fail("CONFLICT", "The release has already run");
  if (release.status === "running" && !(await jobCrashed(ctx, release.jobId))) {
    fail("CONFLICT", "The release is running");
  }
  const first = await ctx.db
    .query("releaseItems")
    .withIndex("by_release", (q) => q.eq("releaseId", release._id))
    .first();
  if (!first) fail("VALIDATION_FAILED", "Add entries to the release first");
  if (actorId.startsWith(TOKEN_ACTOR)) {
    // A token runs only releases whose every item is in a stage it may publish to; each item is
    // checked again when it runs (publishEntry / unpublishEntry).
    const items = ctx.db
      .query("releaseItems")
      .withIndex("by_release", (q) => q.eq("releaseId", release._id));
    for await (const item of items) {
      if (item.status === "done") continue;
      try {
        await assertCanPublishToStage(ctx, {
          projectId: release.projectId,
          userId: actorId,
          stage: item.stage,
        });
      } catch {
        fail(
          "FORBIDDEN",
          `This token can't run the release: item ${item._id} (entry ${item.entryId}) acts on the ${item.stage} stage, outside the token's stages`,
          { itemId: item._id, stage: item.stage },
        );
      }
    }
  }
}

/** Starts running the release now, as `actorId` (convex/releases.ts `execute`). */
export async function startRelease(
  ctx: MutationCtx,
  release: Doc<"releases">,
  actorId: string,
): Promise<void> {
  await assertRunnable(ctx, release, actorId);
  if (release.status === "scheduled" && release.jobId) await ctx.scheduler.cancel(release.jobId);
  const now = Date.now();
  const jobId = await ctx.scheduler.runAfter(0, internal.releases.execute, {
    releaseId: release._id,
  });
  await ctx.db.patch(release._id, {
    status: "running",
    runBy: actorId,
    runAt: now,
    timezone: undefined,
    jobId,
    updatedAt: now,
  });
  await audit(ctx, {
    projectId: release.projectId,
    environmentId: release.environmentId,
    actorId,
    action: "release.run",
    targetType: "release",
    targetId: release._id,
    details: { name: release.name },
  });
}

/**
 * Lets go of an entry that's being deleted for good (lib/trash.ts purges): its pending scheduled
 * actions are cancelled, and it leaves every release that hasn't run, with a note on the
 * release. Finished schedules and releases keep it as history ("Deleted entry").
 */
export async function forgetPurgedEntry(
  ctx: MutationCtx,
  entry: Doc<"entries">,
  actorId: string,
): Promise<void> {
  const now = Date.now();
  const pending = await ctx.db
    .query("scheduledActions")
    .withIndex("by_entry_status", (q) => q.eq("entryId", entry._id).eq("status", "pending"))
    .collect();
  for (const schedule of pending) {
    if (schedule.jobId) await ctx.scheduler.cancel(schedule.jobId);
    await ctx.db.patch(schedule._id, {
      status: "cancelled",
      finishedAt: now,
      error: { code: "NOT_FOUND", message: "The entry was deleted for good" },
    });
  }
  const items = await ctx.db
    .query("releaseItems")
    .withIndex("by_entry", (q) => q.eq("entryId", entry._id))
    .collect();
  for (const item of items) {
    const release = await ctx.db.get(item.releaseId);
    if (!release || release.status === "done" || release.status === "running") continue;
    await ctx.db.delete(item._id);
    await ctx.db.patch(release._id, {
      updatedAt: now,
      notes: [
        ...(release.notes ?? []),
        { at: now, message: "An entry was deleted for good and left the release" },
      ],
    });
    await audit(ctx, {
      projectId: release.projectId,
      environmentId: release.environmentId,
      actorId,
      action: "release.item.remove",
      targetType: "release",
      targetId: release._id,
      details: { name: release.name, entryId: entry._id, reason: "entry deleted for good" },
    });
  }
}
