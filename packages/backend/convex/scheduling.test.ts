import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const MINUTE = 60_000;

async function setup(t: Backend) {
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
  ]);
  const createPost = (data: Record<string, unknown>) =>
    project.owner.mutation(api.entries.create, {
      environmentId: project.environmentId,
      modelApiId: "Post",
      data,
    });
  const published = (entryId: Id<"entries">) =>
    project.owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" });
  const scheduleRow = (scheduleId: Id<"scheduledActions">) =>
    t.run((ctx) => ctx.db.get(scheduleId));
  return { ...project, createPost, published, scheduleRow };
}

describe("scheduled publishing", () => {
  it("publishes at the scheduled time, as the person who scheduled it", async () => {
    const t = newBackend();
    const { owner, environmentId, createPost, published, scheduleRow } = await setup(t);
    const entryId = await createPost({ title: "Launch" });
    const runAt = Date.now() + 10 * MINUTE;
    const scheduleId = await owner.mutation(api.scheduling.schedule, {
      entryId,
      action: "publish",
      runAt,
      timezone: "Europe/Berlin",
    });

    expect(await published(entryId)).toBeNull();
    const upcoming = await owner.query(api.scheduling.agenda, { environmentId, filter: "pending" });
    expect(upcoming).toMatchObject([
      { kind: "schedule", id: scheduleId, runAt, timezone: "Europe/Berlin", status: "pending" },
    ]);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await published(entryId))?.data.title).toBe("Launch");
    expect(await scheduleRow(scheduleId)).toMatchObject({ status: "done" });
    const publishes = await t.run((ctx) =>
      ctx.db
        .query("auditLog")
        .filter((q) => q.eq(q.field("action"), "entry.publish"))
        .collect(),
    );
    expect(publishes.map((row) => row.actorId)).toEqual([owner.userId]);
    const done = await owner.query(api.scheduling.agenda, { environmentId, filter: "completed" });
    expect(done.map((item) => item.id)).toEqual([scheduleId]);
  });

  it("fails with a clear error when the scheduler lost the permission before it ran", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, createPost, published, scheduleRow } = await setup(t);
    const editor = await addMember(t, projectId, "editor", "editor");
    const entryId = await createPost({ title: "Embargoed" });
    const scheduleId = await editor.mutation(api.scheduling.schedule, {
      entryId,
      action: "publish",
      runAt: Date.now() + MINUTE,
    });
    await t.run(async (ctx) => {
      const viewer = await ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", "viewer"))
        .unique();
      const member = await ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) =>
          q.eq("projectId", projectId).eq("userId", editor.userId),
        )
        .unique();
      if (!viewer || !member) throw new Error("missing role or member");
      await ctx.db.patch(member._id, { roleId: viewer._id });
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await published(entryId)).toBeNull();
    const row = await scheduleRow(scheduleId);
    expect(row?.status).toBe("failed");
    expect(row?.error?.code).toBe("FORBIDDEN");
    expect(row?.error?.message).toContain("content:publish");
    expect(
      (
        await owner.query(api.scheduling.agenda, {
          environmentId,
          filter: "failed",
        })
      ).length,
    ).toBe(1);
  });

  it("stores the validation errors when the entry can't be published", async () => {
    const t = newBackend();
    const { owner, createPost, published, scheduleRow } = await setup(t);
    const entryId = await createPost({ body: "No title yet" });
    const scheduleId = await owner.mutation(api.scheduling.schedule, {
      entryId,
      action: "publish",
      runAt: Date.now() + MINUTE,
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await published(entryId)).toBeNull();
    const row = await scheduleRow(scheduleId);
    expect(row?.status).toBe("failed");
    expect(row?.error?.code).toBe("VALIDATION_FAILED");
    expect(row?.error?.details).toMatchObject({ errors: [{ path: "title", code: "required" }] });
  });

  it("cancels and reschedules pending actions, and rejects times in the past", async () => {
    const t = newBackend();
    const { owner, environmentId, createPost, published, scheduleRow } = await setup(t);
    const entryId = await createPost({ title: "Maybe" });
    expect(
      await errorCode(
        owner.mutation(api.scheduling.schedule, {
          entryId,
          action: "publish",
          runAt: Date.now() - MINUTE,
        }),
      ),
    ).toBe("VALIDATION_FAILED");

    const cancelled = await owner.mutation(api.scheduling.schedule, {
      entryId,
      action: "publish",
      runAt: Date.now() + MINUTE,
    });
    await owner.mutation(api.scheduling.cancel, { scheduleId: cancelled });
    const moved = await owner.mutation(api.scheduling.schedule, {
      entryId,
      action: "publish",
      runAt: Date.now() + MINUTE,
    });
    const later = Date.now() + 60 * MINUTE;
    await owner.mutation(api.scheduling.reschedule, { scheduleId: moved, runAt: later });
    expect(
      (await owner.query(api.scheduling.forEntry, { entryId })).schedules.map((s) => s.runAt),
    ).toEqual([later]);

    vi.advanceTimersByTime(2 * MINUTE);
    await t.finishInProgressScheduledFunctions();
    expect(await published(entryId)).toBeNull();
    expect(await scheduleRow(cancelled)).toMatchObject({ status: "cancelled" });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await published(entryId)).not.toBeNull();
    expect(await errorCode(owner.mutation(api.scheduling.cancel, { scheduleId: moved }))).toBe(
      "CONFLICT",
    );
    const calendar = await owner.query(api.scheduling.calendar, {
      environmentId,
      from: 0,
      to: later + 1,
    });
    // Cancelled actions aren't on the calendar.
    expect(calendar.map((item) => item.id)).toEqual([moved]);
  });

  it("schedules through the GraphQL API", async () => {
    const t = newBackend();
    const { owner, environmentId, createPost, published } = await setup(t);
    const entryId = await createPost({ title: "Via API" });
    const at = new Date(Date.now() + 5 * MINUTE).toISOString();
    const body = JSON.parse(
      await owner.mutation(api.graphql.studioMutate, {
        environmentId,
        query: `mutation { schedulePublishPost(where: { id: "${entryId}" }, at: "${at}") { action stage status runAt } }`,
      }),
    );
    expect(body).toEqual({
      data: {
        schedulePublishPost: {
          action: "publish",
          stage: "PUBLISHED",
          status: "pending",
          runAt: at,
        },
      },
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await published(entryId)).not.toBeNull();
  });
});
