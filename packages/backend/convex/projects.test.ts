import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";

describe("instance membership", () => {
  it("makes the first user the owner and later users members", async () => {
    const t = newBackend();
    const alice = await signUp(t, "alice");
    const bob = await signUp(t, "bob");
    expect(await alice.mutation(api.instance.ensureMember, {})).toBe("owner");
    expect(await alice.mutation(api.instance.ensureMember, {})).toBe("owner");
    expect(await bob.mutation(api.instance.ensureMember, {})).toBe("member");
    expect(await bob.query(api.instance.me, {})).toMatchObject({ username: "bob", role: "member" });
  });

  it("rejects callers without a session", async () => {
    const t = newBackend();
    expect(await errorCode(t.mutation(api.instance.ensureMember, {}))).toBe("UNAUTHENTICATED");
  });
});

describe("projects", () => {
  async function ownerAndMember() {
    const t = newBackend();
    const owner = await signUp(t, "owner");
    const member = await signUp(t, "member");
    await owner.mutation(api.instance.ensureMember, {});
    await member.mutation(api.instance.ensureMember, {});
    return { t, owner, member };
  }

  it("seeds 6 system roles and the main environment with DRAFT and PUBLISHED", async () => {
    const { t, owner } = await ownerAndMember();
    const projectId = await owner.mutation(api.projects.create, { name: "Demo", slug: "demo" });
    const roles = await t.run((ctx) =>
      ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", projectId))
        .collect(),
    );
    expect(roles.map((role) => role.key).sort()).toEqual([
      "admin",
      "contributor",
      "developer",
      "editor",
      "owner",
      "viewer",
    ]);
    const [environment] = await owner.query(api.environments.listByProject, { projectId });
    expect(environment).toMatchObject({
      apiId: "main",
      isPrimary: true,
      schemaVersion: 0,
      defaultLocale: "en",
    });
    expect(environment?.stages.map((stage) => stage.apiId)).toEqual(["DRAFT", "PUBLISHED"]);
    expect(await owner.query(api.projects.list, {})).toEqual([
      expect.objectContaining({ slug: "demo", name: "Demo" }),
    ]);
  });

  it("forbids members from creating projects", async () => {
    const { member } = await ownerAndMember();
    expect(await errorCode(member.mutation(api.projects.create, { name: "X", slug: "x" }))).toBe(
      "FORBIDDEN",
    );
  });

  it("rejects a duplicate slug", async () => {
    const { owner } = await ownerAndMember();
    await owner.mutation(api.projects.create, { name: "Demo", slug: "demo" });
    expect(
      await errorCode(owner.mutation(api.projects.create, { name: "Demo 2", slug: "demo" })),
    ).toBe("CONFLICT");
  });

  it("hides a project from non-members", async () => {
    const { owner, member } = await ownerAndMember();
    await owner.mutation(api.projects.create, { name: "Demo", slug: "demo" });
    expect(await errorCode(member.query(api.projects.getBySlug, { slug: "demo" }))).toBe(
      "NOT_FOUND",
    );
    expect(await member.query(api.projects.list, {})).toEqual([]);
  });
});

describe("project deletion", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it("hides the project at once and purges all of its data in the background", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [
      { op: "createModel", model: postModel },
      {
        op: "createModel",
        model: {
          id: "mdl_page",
          apiId: "Page",
          pluralApiId: "Pages",
          displayName: "Page",
          kind: "model",
          fields: [
            field({
              id: "fld_related",
              apiId: "related",
              type: "reference",
              config: { allowedModelIds: [postModel.id] },
            }),
          ],
        },
      },
      {
        op: "createEnumeration",
        enumeration: {
          id: "enm_tone",
          apiId: "Tone",
          displayName: "Tone",
          values: [{ id: "val_calm", apiId: "calm", displayName: "Calm" }],
        },
      },
    ]);
    const postId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello", slug: "hello" },
    });
    await owner.mutation(api.entries.publish, { entryId: postId });
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Page",
      data: { related: postId },
    });
    const keptId = await owner.mutation(api.projects.create, { name: "Keep", slug: "keep" });

    const rowsOf = () =>
      t.run(async (ctx) => {
        const tables = {
          environments: await ctx.db.query("environments").collect(),
          models: await ctx.db.query("models").collect(),
          enumerations: await ctx.db.query("enumerations").collect(),
          schemaChangesets: await ctx.db.query("schemaChangesets").collect(),
          entries: await ctx.db.query("entries").collect(),
          entryDocuments: await ctx.db.query("entryDocuments").collect(),
          entryVersions: await ctx.db.query("entryVersions").collect(),
          fieldIndex: await ctx.db.query("fieldIndex").collect(),
          entryReferences: await ctx.db.query("entryReferences").collect(),
          auditLog: await ctx.db.query("auditLog").collect(),
          roles: await ctx.db.query("roles").collect(),
          projectMembers: await ctx.db.query("projectMembers").collect(),
        };
        return Object.fromEntries(
          Object.entries(tables).map(([table, rows]) => [
            table,
            rows.filter(
              (row) =>
                row._id === environmentId ||
                ("projectId" in row && row.projectId === projectId) ||
                ("environmentId" in row && row.environmentId === environmentId),
            ).length,
          ]),
        );
      });
    const before = await rowsOf();
    for (const table of Object.keys(before)) expect(before[table], table).toBeGreaterThan(0);

    expect(
      await owner.mutation(api.projects.remove, { projectId, confirmSlug: "demo" }),
    ).toBeNull();
    expect(await errorCode(owner.query(api.projects.getBySlug, { slug: "demo" }))).toBe(
      "NOT_FOUND",
    );
    expect((await owner.query(api.projects.list, {})).map((project) => project.slug)).toEqual([
      "keep",
    ]);

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const after = await rowsOf();
    for (const table of Object.keys(after)) expect(after[table], table).toBe(0);
    const kept = await t.run((ctx) =>
      ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", keptId))
        .collect(),
    );
    expect(kept).toHaveLength(6);
  });

  it("requires the project slug as confirmation", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    expect(
      await errorCode(owner.mutation(api.projects.remove, { projectId, confirmSlug: "Demo" })),
    ).toBe("VALIDATION_FAILED");
    expect(await owner.query(api.projects.getBySlug, { slug: "demo" })).toMatchObject({
      project: { slug: "demo" },
    });
  });

  it("forbids project members without project:admin", async () => {
    const t = newBackend();
    const { projectId } = await setupProject(t);
    const editor = await signUp(t, "editor");
    await editor.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", "editor"))
        .unique();
      if (!role) throw new Error("no editor role");
      await ctx.db.insert("projectMembers", { projectId, userId: editor.userId, roleId: role._id });
    });
    expect(
      await errorCode(editor.mutation(api.projects.remove, { projectId, confirmSlug: "demo" })),
    ).toBe("FORBIDDEN");
  });
});
