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

async function setup(t: Backend) {
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
  ]);
  const { owner, environmentId } = project;
  const createPost = (data: Record<string, unknown>) =>
    owner.mutation(api.entries.create, { environmentId, modelApiId: "Post", data });
  const published = (entryId: Id<"entries">) =>
    owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" });
  const createRelease = (name: string, allowBatched = false) =>
    owner.mutation(api.releases.create, { environmentId, name, allowBatched });
  const getRelease = async (releaseId: Id<"releases">) => {
    const detail = await owner.query(api.releases.get, { releaseId });
    if (!detail) throw new Error("release not found");
    return detail;
  };
  return { ...project, createPost, published, createRelease, getRelease };
}

describe("releases", () => {
  it("runs atomically: one failing item rolls the whole release back", async () => {
    const t = newBackend();
    const { owner, createPost, published, createRelease, getRelease } = await setup(t);
    const ready = await createPost({ title: "Ready" });
    const broken = await createPost({ body: "Missing its title" });
    const releaseId = await createRelease("Launch");
    await owner.mutation(api.releases.addItems, {
      releaseId,
      entryIds: [ready, broken],
      action: "publish",
    });

    const check = await owner.mutation(api.releases.check, { releaseId });
    expect(check).toEqual({ checked: 2, total: 2, problems: 1, atomic: true });
    const checked = await getRelease(releaseId);
    expect(checked.items.find((item) => item.entryId === broken)?.problem?.code).toBe(
      "VALIDATION_FAILED",
    );
    expect(checked.items.find((item) => item.entryId === ready)?.problem).toBeUndefined();
    // The check wrote nothing.
    expect(await published(ready)).toBeNull();

    await owner.mutation(api.releases.run, { releaseId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const failed = await getRelease(releaseId);
    expect(failed.release).toMatchObject({ status: "failed", mode: "atomic" });
    expect(failed.release.error?.message).toMatch(/^Nothing was published/);
    expect(failed.items.find((item) => item.entryId === broken)?.status).toBe("failed");
    expect(failed.items.find((item) => item.entryId === ready)?.status).toBe("pending");
    expect(await published(ready)).toBeNull();
    const audits = await t.run((ctx) =>
      ctx.db
        .query("auditLog")
        .filter((q) => q.eq(q.field("action"), "entry.publish"))
        .collect(),
    );
    expect(audits).toEqual([]);

    // Fixed, it runs again and applies everything.
    await owner.mutation(api.entries.update, {
      entryId: broken,
      locale: "en",
      data: { title: "Fixed" },
    });
    await owner.mutation(api.releases.run, { releaseId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect((await getRelease(releaseId)).release.status).toBe("done");
    expect((await published(ready))?.data.title).toBe("Ready");
    expect((await published(broken))?.data.title).toBe("Fixed");
    expect(await errorCode(owner.mutation(api.releases.run, { releaseId }))).toBe("CONFLICT");
  });

  it("runs too-big releases in batches only when allowed, reporting failed items", async () => {
    const t = newBackend();
    const { owner, createPost, published, createRelease, getRelease } = await setup(t);
    // Each copy writes the 700 KB document and its version: about 1.4 MB per entry, so ten
    // entries are past the 12 MiB a single transaction may write.
    const big = "x".repeat(700_000);
    const entries: Id<"entries">[] = [];
    for (let index = 0; index < 10; index += 1) {
      entries.push(await createPost({ title: `Big ${index}`, body: big }));
    }
    const broken = await createPost({ body: "Missing its title" });
    const releaseId = await createRelease("Big launch");
    await owner.mutation(api.releases.addItems, {
      releaseId,
      entryIds: [...entries, broken],
      action: "publish",
    });

    await owner.mutation(api.releases.run, { releaseId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const refused = await getRelease(releaseId);
    expect(refused.release).toMatchObject({ status: "failed", error: { code: "TOO_LARGE" } });
    for (const entryId of entries) expect(await published(entryId)).toBeNull();

    await owner.mutation(api.releases.update, { releaseId, allowBatched: true });
    await owner.mutation(api.releases.run, { releaseId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const partial = await getRelease(releaseId);
    expect(partial.release).toMatchObject({
      status: "partial",
      mode: "batched",
      counts: { pending: 0, done: 10, failed: 1 },
    });
    expect(partial.items.find((item) => item.entryId === broken)?.error?.code).toBe(
      "VALIDATION_FAILED",
    );
    for (const entryId of entries) expect(await published(entryId)).not.toBeNull();
  });

  it("checks each item's permission when a scheduled release runs", async () => {
    const t = newBackend();
    const { projectId, environmentId, createPost, published } = await setup(t);
    const editor = await addMember(t, projectId, "editor", "editor");
    const entryId = await createPost({ title: "Later" });
    const releaseId = await editor.mutation(api.releases.create, { environmentId, name: "Friday" });
    await editor.mutation(api.releases.addItems, {
      releaseId,
      entryIds: [entryId],
      action: "publish",
    });
    await editor.mutation(api.releases.schedule, { releaseId, runAt: Date.now() + 60_000 });
    await t.run(async (ctx) => {
      const member = await ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) =>
          q.eq("projectId", projectId).eq("userId", editor.userId),
        )
        .unique();
      if (member) await ctx.db.delete(member._id);
    });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const release = await t.run((ctx) => ctx.db.get(releaseId));
    expect(release).toMatchObject({ status: "failed", error: { code: "FORBIDDEN" } });
    expect(await published(entryId)).toBeNull();
  });

  it("merges one release into another", async () => {
    const t = newBackend();
    const { owner, createPost, createRelease, getRelease } = await setup(t);
    const [a, b, c] = [
      await createPost({ title: "A" }),
      await createPost({ title: "B" }),
      await createPost({ title: "C" }),
    ];
    const source = await createRelease("Source");
    const target = await createRelease("Target");
    await owner.mutation(api.releases.addItems, {
      releaseId: source,
      entryIds: [a, b],
      action: "publish",
    });
    await owner.mutation(api.releases.addItems, {
      releaseId: target,
      entryIds: [b, c],
      action: "unpublish",
    });

    expect(
      await owner.mutation(api.releases.merge, { sourceId: source, targetId: target }),
    ).toEqual({
      moved: 1,
      skipped: 1,
    });
    expect(await owner.query(api.releases.get, { releaseId: source })).toBeNull();
    const merged = await getRelease(target);
    expect(merged.items.map((item) => [item.entryId, item.action]).sort()).toEqual(
      [
        [a, "publish"],
        [b, "unpublish"],
        [c, "unpublish"],
      ].sort(),
    );
  });

  it("previews the published stage as it will be after the release (release perspective)", async () => {
    const t = newBackend();
    const { owner, environmentId, createPost, createRelease } = await setup(t);
    const changed = await createPost({ title: "Old title" });
    const gone = await createPost({ title: "Going away" });
    for (const entryId of [changed, gone]) {
      await owner.mutation(api.entries.publish, { entryId });
    }
    await owner.mutation(api.entries.update, {
      entryId: changed,
      locale: "en",
      data: { title: "New title" },
    });
    const fresh = await createPost({ title: "Brand new" });
    const releaseId = await createRelease("Relaunch");
    await owner.mutation(api.releases.addItems, {
      releaseId,
      entryIds: [changed, fresh],
      action: "publish",
    });
    await owner.mutation(api.releases.addItems, {
      releaseId,
      entryIds: [gone],
      action: "unpublish",
    });

    const read = async (query: string) =>
      JSON.parse(await owner.query(api.graphql.studio, { environmentId, query }));
    const titles = async (release: string | null) =>
      (
        await read(
          `{ posts(stage: PUBLISHED${release ? `, release: "${release}"` : ""}, orderBy: title_ASC) { title } }`,
        )
      ).data.posts.map((post: { title: string }) => post.title);

    expect(await titles(null)).toEqual(["Going away", "Old title"]);
    expect(await titles(releaseId)).toEqual(["Brand new", "New title"]);
    // With a filter, the release's drafts are matched too.
    const filtered = await read(
      `{ posts(stage: PUBLISHED, release: "${releaseId}", where: { title_starts_with: "Brand" }) { title documentInStages } }`,
    );
    expect(filtered.data.posts).toEqual([
      { title: "Brand new", documentInStages: ["DRAFT", "PUBLISHED"] },
    ]);
    const single = await read(
      `{ post(where: { id: "${gone}" }, stage: PUBLISHED, release: "${releaseId}") { title } }`,
    );
    expect(single.data.post).toBeNull();
    const unknown = await read(`{ posts(stage: PUBLISHED, release: "nope") { title } }`);
    expect(unknown.errors[0].extensions.code).toBe("BAD_REQUEST");
  });
  it("lets go of an entry deleted for good: schedules cancelled, open releases noted", async () => {
    const t = newBackend();
    const { owner, createPost, createRelease, getRelease } = await setup(t);
    const doomed = await createPost({ title: "Doomed" });
    const kept = await createPost({ title: "Kept" });
    const releaseId = await createRelease("Launch");
    await owner.mutation(api.releases.addItems, {
      releaseId,
      entryIds: [doomed, kept],
      action: "publish",
    });
    const scheduleId = await owner.mutation(api.scheduling.schedule, {
      entryId: doomed,
      action: "publish",
      runAt: Date.now() + 60_000,
    });

    await owner.mutation(api.entries.remove, { entryId: doomed });
    // In the trash it's still planned: a restore brings it back.
    expect((await getRelease(releaseId)).items).toHaveLength(2);
    await owner.mutation(api.trash.purge, { entryId: doomed });

    const schedule = await t.run((ctx) => ctx.db.get(scheduleId));
    expect(schedule).toMatchObject({ status: "cancelled", error: { code: "NOT_FOUND" } });
    const release = await getRelease(releaseId);
    expect(release.items.map((item) => item.entryId)).toEqual([kept]);
    expect(release.release.notes).toHaveLength(1);
    // The cancelled job never runs.
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(await t.run((ctx) => ctx.db.get(scheduleId))).toMatchObject({ status: "cancelled" });
  });
});
