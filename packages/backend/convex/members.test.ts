import { describe, expect, it } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

async function roleId(t: Backend, projectId: Id<"projects">, key: string) {
  return await t.run(async (ctx) => {
    const role = await ctx.db
      .query("roles")
      .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", key))
      .unique();
    if (!role) throw new Error(`no ${key} role`);
    return role._id;
  });
}

/** Signs `username` up and joins the install, without any project membership. */
async function newcomer(t: Backend, username: string) {
  const client = await signUp(t, username);
  await client.mutation(api.instance.ensureMember, {});
  return client;
}

describe("invitations", () => {
  it("make whoever accepts the link a member with its role, once", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    const { secret } = await owner.mutation(api.invitations.create, {
      projectId,
      roleId: await roleId(t, projectId, "editor"),
      email: "bob@example.com",
    });
    expect(await owner.query(api.invitations.list, { projectId })).toMatchObject([
      { email: "bob@example.com", roleName: "Editor", invitedBy: "owner" },
    ]);

    const bob = await newcomer(t, "bob");
    expect(await errorCode(bob.query(api.projects.getBySlug, { slug: "demo" }))).toBe("NOT_FOUND");
    expect(await bob.query(api.invitations.preview, { secret })).toEqual({
      projectName: "Demo",
      projectSlug: "demo",
      roleName: "Editor",
      invitedBy: "owner",
      expired: false,
      alreadyMember: false,
    });
    expect(await bob.mutation(api.invitations.accept, { secret })).toBe("demo");
    expect((await bob.query(api.projects.getBySlug, { slug: "demo" })).permissions).toContain(
      "content:publish",
    );
    expect(await owner.query(api.members.list, { projectId })).toMatchObject([
      { username: "bob", roleName: "Editor" },
      { username: "owner", roleName: "Owner" },
    ]);

    // Used up.
    expect(await owner.query(api.invitations.list, { projectId })).toEqual([]);
    const carol = await newcomer(t, "carol");
    expect(await carol.query(api.invitations.preview, { secret })).toBeNull();
    expect(await errorCode(carol.mutation(api.invitations.accept, { secret }))).toBe("NOT_FOUND");
  });

  it("can't be accepted once expired, and reject a bad email", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    const viewer = await roleId(t, projectId, "viewer");
    expect(
      await errorCode(
        owner.mutation(api.invitations.create, { projectId, roleId: viewer, email: "nope" }),
      ),
    ).toBe("VALIDATION_FAILED");
    const { secret, invitationId } = await owner.mutation(api.invitations.create, {
      projectId,
      roleId: viewer,
    });
    await t.run((ctx) => ctx.db.patch(invitationId, { expiresAt: Date.now() - 1 }));
    const bob = await newcomer(t, "bob");
    expect(await bob.query(api.invitations.preview, { secret })).toMatchObject({ expired: true });
    expect(await errorCode(bob.mutation(api.invitations.accept, { secret }))).toBe("CONFLICT");
  });
});

describe("members and roles", () => {
  it("never let anyone grant, change or remove more than they hold", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    const leadRole = await owner.mutation(api.roles.create, {
      projectId,
      name: "Team lead",
      permissions: [
        "members:manage",
        "settings:read",
        "content:read",
        "content:create",
        "content:update",
        "content:delete",
        "content:publish",
      ],
    });
    const lead = await newcomer(t, "lead");
    const { secret } = await owner.mutation(api.invitations.create, {
      projectId,
      roleId: leadRole,
    });
    await lead.mutation(api.invitations.accept, { secret });

    const developer = await roleId(t, projectId, "developer");
    const editor = await roleId(t, projectId, "editor");
    expect(
      await errorCode(lead.mutation(api.invitations.create, { projectId, roleId: developer })),
    ).toBe("FORBIDDEN");
    await lead.mutation(api.invitations.create, { projectId, roleId: editor });

    const dev = await addMember(t, projectId, "dev", "developer");
    expect(
      await errorCode(
        lead.mutation(api.members.changeRole, { projectId, userId: dev.userId, roleId: editor }),
      ),
    ).toBe("FORBIDDEN");
    expect(
      await errorCode(lead.mutation(api.members.remove, { projectId, userId: dev.userId })),
    ).toBe("FORBIDDEN");
    expect(
      await errorCode(
        lead.mutation(api.roles.create, {
          projectId,
          name: "Schema people",
          permissions: ["content:read", "schema:write"],
        }),
      ),
    ).toBe("FORBIDDEN");

    // Without members:manage, a member may only leave.
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(
      await errorCode(viewer.mutation(api.members.remove, { projectId, userId: dev.userId })),
    ).toBe("FORBIDDEN");
    await viewer.mutation(api.members.remove, { projectId, userId: viewer.userId });
    expect(await errorCode(viewer.query(api.projects.getBySlug, { slug: "demo" }))).toBe(
      "NOT_FOUND",
    );
  });

  it("apply a custom role's permissions to its members as they change", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const create = (name: string, permissions: string[]) =>
      owner.mutation(api.roles.create, { projectId, name, permissions });
    expect(await errorCode(create("Reader-less", ["content:update"]))).toBe("VALIDATION_FAILED");
    expect(await errorCode(create("editor", ["content:read"]))).toBe("CONFLICT");
    const translator = await create("Translator", ["content:read", "content:update"]);

    const tina = await newcomer(t, "tina");
    const { secret } = await owner.mutation(api.invitations.create, {
      projectId,
      roleId: translator,
    });
    await tina.mutation(api.invitations.accept, { secret });
    const newPost = () =>
      tina.mutation(api.entries.create, {
        environmentId,
        modelApiId: "Post",
        data: { title: "x" },
      });
    expect(await errorCode(newPost())).toBe("FORBIDDEN");

    await owner.mutation(api.roles.update, {
      roleId: translator,
      name: "Translator",
      permissions: ["content:read", "content:update", "content:create"],
    });
    await newPost();

    expect(
      await errorCode(
        owner.mutation(api.roles.update, {
          roleId: await roleId(t, projectId, "viewer"),
          name: "Viewer",
          permissions: ["content:read", "content:create"],
        }),
      ),
    ).toBe("FORBIDDEN");
    expect(await errorCode(owner.mutation(api.roles.remove, { roleId: translator }))).toBe(
      "CONFLICT",
    );
    await owner.mutation(api.members.changeRole, {
      projectId,
      userId: tina.userId,
      roleId: await roleId(t, projectId, "viewer"),
    });
    await owner.mutation(api.roles.remove, { roleId: translator });
    expect((await owner.query(api.roles.list, { projectId })).map((role) => role.name)).toEqual([
      "Owner",
      "Admin",
      "Developer",
      "Editor",
      "Contributor",
      "Viewer",
    ]);
  });

  it("keep at least one owner", async () => {
    const t = newBackend();
    const { owner, projectId } = await setupProject(t);
    const ownerRole = await roleId(t, projectId, "owner");
    const editor = await roleId(t, projectId, "editor");
    const demote = () =>
      owner.mutation(api.members.changeRole, { projectId, userId: owner.userId, roleId: editor });
    expect(await errorCode(demote())).toBe("CONFLICT");
    expect(
      await errorCode(owner.mutation(api.members.remove, { projectId, userId: owner.userId })),
    ).toBe("CONFLICT");

    const second = await addMember(t, projectId, "second", "admin");
    await owner.mutation(api.members.changeRole, {
      projectId,
      userId: second.userId,
      roleId: ownerRole,
    });
    await demote();
    expect(await owner.query(api.members.list, { projectId })).toMatchObject([
      { username: "owner", roleName: "Editor" },
      { username: "second", roleName: "Owner" },
    ]);
  });
});
