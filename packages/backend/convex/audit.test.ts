import { describe, expect, it } from "vitest";
import { addMember, errorCode, newBackend, setupProject, signUp } from "../test/setup";
import { api } from "./_generated/api";

const page = { numItems: 50, cursor: null };

describe("audit log", () => {
  it("lists actions newest first, with actors, filters and pages", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    const { tokenId } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Website",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    await owner.mutation(api.apiTokens.revoke, { tokenId });

    const all = await owner.query(api.audit.list, { projectId, paginationOpts: page });
    expect(all.page.map((entry) => entry.action)).toEqual([
      "token.revoke",
      "token.create",
      "project.create",
    ]);
    expect(all.page[0]).toMatchObject({
      actor: { id: owner.userId, kind: "user", name: "owner" },
      targetType: "apiToken",
      targetId: tokenId,
      details: { name: "Website" },
    });

    const byAction = await owner.query(api.audit.list, {
      projectId,
      action: "token.create",
      paginationOpts: page,
    });
    expect(byAction.page.map((entry) => entry.action)).toEqual(["token.create"]);
    const byTarget = await owner.query(api.audit.list, {
      projectId,
      targetType: "project",
      actorId: owner.userId,
      paginationOpts: page,
    });
    expect(byTarget.page.map((entry) => entry.action)).toEqual(["project.create"]);
    const nobody = await owner.query(api.audit.list, {
      projectId,
      actorId: "someone-else",
      paginationOpts: page,
    });
    expect(nobody.page).toEqual([]);

    const latest = all.page[0]?._creationTime ?? 0;
    const future = await owner.query(api.audit.list, {
      projectId,
      from: latest + 1,
      paginationOpts: page,
    });
    expect(future.page).toEqual([]);
    const upToNow = await owner.query(api.audit.list, {
      projectId,
      to: latest,
      paginationOpts: page,
    });
    expect(upToNow.page).toHaveLength(3);

    const first = await owner.query(api.audit.list, {
      projectId,
      paginationOpts: { numItems: 2, cursor: null },
    });
    expect(first.page).toHaveLength(2);
    const second = await owner.query(api.audit.list, {
      projectId,
      paginationOpts: { numItems: 2, cursor: first.continueCursor },
    });
    expect(second.page.map((entry) => entry.action)).toEqual(["project.create"]);
  });

  it("names token actors, and revoked tokens as such", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    await t.run(async (ctx) => {
      await ctx.db.insert("auditLog", {
        projectId,
        actorId: "token:not-a-token",
        action: "entry.create",
        targetType: "entry",
        targetId: "x",
      });
    });
    const { page: entries } = await owner.query(api.audit.list, {
      projectId,
      action: "entry.create",
      paginationOpts: page,
    });
    expect(entries[0]?.actor).toEqual({
      id: "token:not-a-token",
      kind: "token",
      name: "Revoked API token",
    });
  });

  it("needs audit:read: owners and developers have it, editors don't, outsiders see nothing", async () => {
    const t = newBackend();
    const { projectId } = await setupProject(t);
    const developer = await addMember(t, projectId, "dev", "developer");
    const editor = await addMember(t, projectId, "eddie", "editor");
    const outsider = await signUp(t, "mallory");
    await outsider.mutation(api.instance.ensureMember, {});

    expect(
      (await developer.query(api.audit.list, { projectId, paginationOpts: page })).page,
    ).not.toEqual([]);
    expect(await errorCode(editor.query(api.audit.list, { projectId, paginationOpts: page }))).toBe(
      "FORBIDDEN",
    );
    expect(await errorCode(editor.action(api.audit.exportLog, { projectId, format: "csv" }))).toBe(
      "FORBIDDEN",
    );
    expect(
      await errorCode(outsider.query(api.audit.list, { projectId, paginationOpts: page })),
    ).toBe("NOT_FOUND");
  });

  it("grants new permissions to system roles of projects created before them", async () => {
    const t = newBackend();
    const { projectId } = await setupProject(t);
    const developer = await addMember(t, projectId, "dev", "developer");
    // A role row as stored before audit:read and settings:read existed.
    await t.run(async (ctx) => {
      const role = await ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", "developer"))
        .unique();
      if (!role) throw new Error("no developer role");
      await ctx.db.patch(role._id, {
        permissions: role.permissions.filter((p) => p !== "audit:read" && p !== "settings:read"),
      });
    });
    expect(
      (await developer.query(api.audit.list, { projectId, paginationOpts: page })).page,
    ).not.toEqual([]);
    const roles = await developer.query(api.roles.list, { projectId });
    expect(roles.find((role) => role.key === "developer")?.permissions).toContain("audit:read");
  });

  it("exports the filtered log as CSV and JSON Lines", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: 'Site, "main"',
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });

    const csv = await owner.action(api.audit.exportLog, { projectId, format: "csv" });
    expect(csv).toMatchObject({ rows: 2, truncated: false });
    expect(csv.filename).toMatch(/^audit-log-\d{4}-\d{2}-\d{2}\.csv$/);
    const lines = csv.content.trimEnd().split("\n");
    expect(lines[0]).toBe(
      "time,actor,actorId,actorKind,action,targetType,targetId,environmentId,details",
    );
    expect(lines[1]).toContain(",owner,");
    expect(lines[1]).toContain(",token.create,apiToken,");
    // Details are JSON, quoted for CSV.
    expect(lines[1]).toContain('"{""name"":""Site, \\""main\\""""');

    const jsonl = await owner.action(api.audit.exportLog, {
      projectId,
      format: "jsonl",
      action: "project.create",
    });
    const rows = jsonl.content
      .trimEnd()
      .split("\n")
      .map((line) => JSON.parse(line));
    expect(rows).toEqual([
      expect.objectContaining({
        action: "project.create",
        actor: { id: owner.userId, kind: "user", name: "owner" },
        targetType: "project",
      }),
    ]);
  });
});

describe("settings:read", () => {
  it("lets roles without settings:write see settings, without secrets or changes", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    const editor = await addMember(t, projectId, "eddie", "editor");
    const viewer = await addMember(t, projectId, "vera", "viewer");
    await owner.mutation(api.webhooks.create, {
      environmentId,
      name: "Deploy",
      url: "https://example.com/hook",
      enabled: true,
      events: ["entry.publish"],
      modelIds: [],
      stages: [],
      includePayload: false,
    });
    await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Website",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });

    expect(await editor.query(api.apiTokens.list, { projectId })).toHaveLength(1);
    const [hook] = await editor.query(api.webhooks.list, { environmentId });
    expect(hook?.secret).toBe("");
    const [ownHook] = await owner.query(api.webhooks.list, { environmentId });
    expect(ownHook?.secret).not.toBe("");
    expect(
      await errorCode(
        editor.mutation(api.apiTokens.create, {
          environmentId,
          name: "Mine",
          permissions: ["content:read"],
          stages: ["PUBLISHED"],
        }),
      ),
    ).toBe("FORBIDDEN");

    expect(await errorCode(viewer.query(api.apiTokens.list, { projectId }))).toBe("FORBIDDEN");
    expect(await errorCode(viewer.query(api.webhooks.list, { environmentId }))).toBe("FORBIDDEN");
  });
});
