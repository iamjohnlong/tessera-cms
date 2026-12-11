import { describe, expect, it } from "vitest";
import {
  type Backend,
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  type SessionClient,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

async function setup(t: Backend) {
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
  ]);
  return project;
}

const draftOf = (client: SessionClient, entryId: Id<"entries">) =>
  client.query(api.entries.get, { entryId, stage: "DRAFT", locale: "en" });

describe("version restore", () => {
  it("restores one field, or a whole version, into the draft", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "One", rating: 3 },
    });
    await owner.mutation(api.entries.publish, { entryId });
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { title: "Two", body: "New body", rating: 4 },
    });
    const revision = { kind: "revision" as const, revision: 1, stage: "PUBLISHED" };

    expect(
      await owner.query(api.versions.data, { entryId, locale: "en", ref: revision }),
    ).toMatchObject({ title: "One", slug: "one", rating: 3 });
    expect(
      await owner.query(api.versions.data, { entryId, locale: "en", ref: { kind: "draft" } }),
    ).toMatchObject({ title: "Two", body: "New body" });

    expect(
      await owner.mutation(api.versions.restore, {
        entryId,
        locale: "en",
        ref: revision,
        fields: ["title"],
      }),
    ).toEqual({ title: "One" });
    const partly = await draftOf(owner, entryId);
    expect(partly?.changed).toBe(true);
    expect(partly?.data).toMatchObject({
      title: "One",
      body: "New body",
      rating: 4,
    });

    await owner.mutation(api.versions.restore, { entryId, locale: "en", ref: revision });
    const draft = await draftOf(owner, entryId);
    expect(draft?.data).toMatchObject({ title: "One", rating: 3, body: null });
    // The draft holds what's published again, so it no longer reads as changed.
    expect(draft?.changed).toBe(false);
    // Restoring never publishes.
    expect(
      (await owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" }))?.data,
    ).toMatchObject({ title: "One", rating: 3 });
    const audit = await t.run((ctx) =>
      ctx.db
        .query("auditLog")
        .filter((q) => q.eq(q.field("action"), "entry.restoreVersion"))
        .collect(),
    );
    expect(audit).toHaveLength(2);
    // Structured, for the activity feed and the audit log to word.
    expect(audit[1]?.details).toEqual({
      locale: "en",
      version: "revision",
      stage: "PUBLISHED",
      revision: 1,
    });
    expect(
      await errorCode(
        owner.mutation(api.versions.restore, { entryId, locale: "en", ref: { kind: "draft" } }),
      ),
    ).toBe("VALIDATION_FAILED");
  });
});

describe("duplicate", () => {
  it("copies the draft with a fresh title, slug and unique values", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello", body: "Text", rating: 2 },
    });
    await owner.mutation(api.entries.publish, { entryId });

    const copy = await owner.mutation(api.entryCopies.duplicate, { entryId });
    expect(copy).not.toBe(entryId);
    const copied = await draftOf(owner, copy);
    expect(copied?.data).toMatchObject({
      title: "Hello (copy)",
      slug: "hello-copy",
      body: "Text",
      rating: 2,
    });
    expect(copied?.documentInStages).toEqual(["DRAFT"]);

    const again = await owner.mutation(api.entryCopies.duplicateMany, { entryIds: [entryId] });
    expect(again.failed).toEqual([]);
    const [second] = again.succeeded;
    if (!second) throw new Error("no duplicate");
    expect((await draftOf(owner, second))?.data.slug).toBe("hello-copy-2");
    // Both duplicates can be published: their slugs don't clash.
    await owner.mutation(api.entries.publish, { entryId: copy });
    await owner.mutation(api.entries.publish, { entryId: second });
  });
});

describe("copy to another project", () => {
  it("maps fields by apiId and reports the ones the target lacks", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const otherProject = await owner.mutation(api.projects.create, {
      name: "Other",
      slug: "other",
    });
    const [other] = await owner.query(api.environments.listByProject, {
      projectId: otherProject,
    });
    if (!other) throw new Error("no environment");
    await changeSchema(owner, other._id, [
      {
        op: "createModel",
        model: {
          id: "mdl_other_post",
          apiId: "Post",
          pluralApiId: "Posts",
          displayName: "Post",
          kind: "model",
          fields: [
            field({ id: "fld_other_title", apiId: "title", type: "string" }),
            field({ id: "fld_other_body", apiId: "body", type: "text" }),
          ],
        },
      },
    ]);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello", body: "Text", rating: 2 },
    });

    const targets = await owner.query(api.entryCopies.targets, {
      environmentId,
      modelApiId: "Post",
    });
    expect(targets).toMatchObject([
      { environmentId: other._id, projectSlug: "other", sameProject: false, hasModel: true },
    ]);
    const result = await owner.mutation(api.entryCopies.copyTo, {
      entryId,
      targetEnvironmentId: other._id,
    });
    expect(result.notes).toEqual(
      expect.arrayContaining([
        "slug: the target has no such field",
        "rating: the target has no such field",
      ]),
    );
    expect((await draftOf(owner, result.entryId))?.data).toEqual({
      title: "Hello",
      body: "Text",
    });
    expect(
      await errorCode(
        owner.mutation(api.entryCopies.copyTo, { entryId, targetEnvironmentId: environmentId }),
      ),
    ).toBe("VALIDATION_FAILED");
  });
});

describe("entry templates", () => {
  it("saves an entry's values without its unique ones and starts entries from them", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setup(t);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Weekly notes", body: "## Agenda", rating: 1 },
    });
    const templateId = await owner.mutation(api.entryTemplates.save, {
      entryId,
      locale: "en",
      name: "Weekly",
    });
    expect(
      await owner.query(api.entryTemplates.list, { environmentId, modelApiId: "Post" }),
    ).toMatchObject([{ _id: templateId, name: "Weekly", createdBy: "owner" }]);

    const created = await owner.mutation(api.entryTemplates.createEntryFrom, {
      templateId,
      environmentId,
    });
    expect(created.notes).toEqual([]);
    expect((await draftOf(owner, created.entryId))?.data).toMatchObject({
      title: "Weekly notes",
      // The slug wasn't saved, so it's made from the title again.
      slug: "weekly-notes",
      body: "## Agenda",
      rating: 1,
    });

    await owner.mutation(api.entryTemplates.remove, { templateId });
    expect(
      await owner.query(api.entryTemplates.list, { environmentId, modelApiId: "Post" }),
    ).toEqual([]);
  });
});
