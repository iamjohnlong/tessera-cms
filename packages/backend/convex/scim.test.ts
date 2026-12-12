import { afterEach, describe, expect, test, vi } from "vitest";
import {
  type Backend,
  errorCode,
  newBackend,
  type SessionClient,
  setupProject,
  signUp,
  TEST_PASSWORD,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

const PATCH_OP = "urn:ietf:params:scim:api:messages:2.0:PatchOp";

afterEach(() => {
  vi.unstubAllEnvs();
});

async function setup() {
  const t = newBackend();
  const { owner, projectId } = await setupProject(t);
  const { token } = await owner.mutation(api.scim.createToken, { name: "Okta" });
  const scim = async (method: string, path: string, body?: unknown, bearer = token) => {
    const response = await t.fetch(`/scim/v2${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${bearer}`,
        ...(body === undefined ? {} : { "Content-Type": "application/scim+json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  return { t, owner, projectId, token, scim };
}

async function membership(t: Backend, projectId: Id<"projects">, userId: string) {
  return await t.run(async (ctx) => {
    const member = await ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
      .unique();
    const role = member ? await ctx.db.get(member.roleId) : null;
    return role?.key ?? null;
  });
}

describe("SCIM token auth", () => {
  test("requires a valid, unrevoked SCIM token", async () => {
    const { owner, scim, token } = await setup();
    expect((await scim("GET", "/ServiceProviderConfig")).status).toBe(200);
    expect((await scim("GET", "/Users/%E0%A4%A")).status).toBe(400);
    expect((await scim("GET", "/Users", undefined, "tscim_wrong-token-value")).status).toBe(401);
    expect((await scim("GET", "/Users", undefined, "tsr_an-api-token")).status).toBe(401);
    const missing = await scim("GET", "/Users", undefined, "");
    expect(missing.status).toBe(401);
    expect(missing.body.schemas).toEqual(["urn:ietf:params:scim:api:messages:2.0:Error"]);

    const { tokens } = await owner.query(api.scim.settings, {});
    expect(tokens).toHaveLength(1);
    expect(JSON.stringify(tokens)).not.toContain(token);
    await owner.mutation(api.scim.revokeToken, { tokenId: tokens[0]?._id as Id<"scimTokens"> });
    expect((await scim("GET", "/Users")).status).toBe(401);
  });

  test("only instance owners manage SCIM tokens", async () => {
    const { t } = await setup();
    const member = await signUp(t, "member");
    await member.mutation(api.instance.ensureMember, {});
    expect(await errorCode(member.mutation(api.scim.createToken, { name: "x" }))).toBe("FORBIDDEN");
  });

  test("deactivating the token's creator revokes it, so it can't reactivate them", async () => {
    const { t, owner } = await setup();
    const second = await signUp(t, "second-owner");
    await second.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      const row = await ctx.db
        .query("instanceMembers")
        .withIndex("by_user", (q) => q.eq("userId", second.userId))
        .unique();
      if (row) await ctx.db.patch(row._id, { role: "owner" });
    });
    const { token } = await second.mutation(api.scim.createToken, { name: "Kept copy" });
    const call = (method: string, path: string, body?: unknown) =>
      t.fetch(`/scim/v2${path}`, {
        method,
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/scim+json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    expect((await call("GET", "/Users")).status).toBe(200);

    await owner.mutation(api.organization.deactivate, { userId: second.userId });
    const reactivate = await call("PATCH", `/Users/${second.userId}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: "replace", path: "active", value: true }],
    });
    expect(reactivate.status).toBe(401);
    const deactivated = await t.run(async (ctx) => {
      const row = await ctx.db
        .query("instanceMembers")
        .withIndex("by_user", (q) => q.eq("userId", second.userId))
        .unique();
      return row?.deactivatedAt !== undefined;
    });
    expect(deactivated).toBe(true);
  });
});

describe("SCIM Users", () => {
  test("create, filter by userName, uniqueness, replace", async () => {
    const { t, scim } = await setup();
    const created = await scim("POST", "/Users", {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:User"],
      userName: "jane@example.com",
      externalId: "00u1",
      name: { givenName: "Jane", familyName: "Doe" },
      emails: [{ value: "Jane@Example.com", type: "work", primary: true }],
      active: true,
    });
    expect(created.status).toBe(201);
    expect(created.body).toMatchObject({
      userName: "jane@example.com",
      externalId: "00u1",
      active: true,
      name: { givenName: "Jane", familyName: "Doe" },
    });
    const id: string = created.body.id;
    const username = await t.run(async (ctx) =>
      ctx.db
        .query("instanceMembers")
        .withIndex("by_user", (q) => q.eq("userId", id))
        .unique(),
    );
    expect(username?.role).toBe("member");

    const found = await scim(
      "GET",
      `/Users?filter=${encodeURIComponent('userName eq "JANE@example.com"')}`,
    );
    expect(found.body.totalResults).toBe(1);
    expect(found.body.Resources[0].id).toBe(id);
    const none = await scim("GET", `/Users?filter=${encodeURIComponent('userName eq "nobody"')}`);
    expect(none.body).toMatchObject({ totalResults: 0, Resources: [] });
    // Existing (non-SCIM) users are matched too, so the IdP can link them.
    const owner = await scim("GET", `/Users?filter=${encodeURIComponent('userName eq "owner"')}`);
    expect(owner.body.totalResults).toBe(1);
    const bad = await scim("GET", `/Users?filter=${encodeURIComponent('title co "x"')}`);
    expect(bad).toMatchObject({ status: 400, body: { scimType: "invalidFilter" } });

    const duplicate = await scim("POST", "/Users", { userName: "jane@example.com" });
    expect(duplicate).toMatchObject({ status: 409, body: { scimType: "uniqueness" } });
    expect((await scim("POST", "/Users", { userName: "owner" })).status).toBe(409);

    const replaced = await scim("PUT", `/Users/${id}`, {
      userName: "jane.doe@example.com",
      displayName: "Jane D.",
      emails: [{ value: "jane.doe@example.com", primary: true }],
      active: true,
    });
    expect(replaced.body).toMatchObject({
      userName: "jane.doe@example.com",
      displayName: "Jane D.",
    });
    expect(replaced.body.externalId).toBeUndefined();
  });

  test("PATCH active=false deactivates; reactivation restores group access", async () => {
    const { t, projectId, scim } = await setup();
    const bob: SessionClient = await signUp(t, "bob");
    await bob.mutation(api.instance.ensureMember, {});
    const group = await scim("POST", "/Groups", {
      displayName: "tessera:demo:viewer",
      members: [{ value: bob.userId }],
    });
    expect(group.status).toBe(201);
    expect(await membership(t, projectId, bob.userId)).toBe("viewer");

    // Entra ID's PATCH style: capitalized op, string boolean.
    const patched = await scim("PATCH", `/Users/${bob.userId}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: "Replace", path: "active", value: "False" }],
    });
    expect(patched).toMatchObject({ status: 200, body: { active: false } });
    expect(await membership(t, projectId, bob.userId)).toBeNull();
    expect(await errorCode(bob.query(api.instance.me, {}))).toBe("UNAUTHENTICATED");
    expect(
      await errorCode(
        t.mutation(api.auth.signInWithUsernamePassword, {
          username: "bob",
          password: TEST_PASSWORD,
        }),
      ),
    ).toBe("FORBIDDEN");
    const audit = await t.run(async (ctx) => ctx.db.query("auditLog").collect());
    expect(audit.filter((row) => row.targetId === bob.userId).map((row) => row.action)).toEqual([
      "member.join",
      "member.remove",
    ]);

    // Okta's PATCH style: no path, an object value.
    await scim("PATCH", `/Users/${bob.userId}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: "replace", value: { active: true } }],
    });
    expect(await membership(t, projectId, bob.userId)).toBe("viewer");
    const again = await t.mutation(api.auth.signInWithUsernamePassword, {
      username: "bob",
      password: TEST_PASSWORD,
    });
    expect(again.status).toBe("complete");
  });

  test("DELETE deprovisions: 404 for SCIM, the user record stays deactivated", async () => {
    const { t, scim } = await setup();
    const created = await scim("POST", "/Users", { userName: "temp@example.com" });
    const id: string = created.body.id;
    expect((await scim("DELETE", `/Users/${id}`)).status).toBe(204);
    expect((await scim("GET", `/Users/${id}`)).status).toBe(404);
    const record = await t.run(async (ctx) => {
      const user = await ctx.db.get(id as Id<"users">);
      const member = await ctx.db
        .query("instanceMembers")
        .withIndex("by_user", (q) => q.eq("userId", id))
        .unique();
      return { user: user !== null, deactivated: member?.deactivatedAt !== undefined };
    });
    expect(record).toEqual({ user: true, deactivated: true });
  });

  test("the last active instance owner can't be deprovisioned", async () => {
    const { owner, scim } = await setup();
    const me = await owner.query(api.instance.me, {});
    const result = await scim("PATCH", `/Users/${me.userId}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: "replace", path: "active", value: false }],
    });
    expect(result.status).toBe(409);
    expect((await owner.query(api.instance.me, {})).role).toBe("owner");
  });
});

describe("SCIM Groups", () => {
  test("membership changes follow the group; Studio memberships are left alone", async () => {
    const { t, projectId, scim } = await setup();
    const alice = await scim("POST", "/Users", { userName: "alice@example.com" });
    const carol = await signUp(t, "carol");
    await carol.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      const editor = await ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", "editor"))
        .unique();
      if (editor)
        await ctx.db.insert("projectMembers", {
          projectId,
          userId: carol.userId,
          roleId: editor._id,
        });
    });

    const group = await scim("POST", "/Groups", { displayName: "tessera:demo:viewer" });
    const groupId: string = group.body.id;
    await scim("PATCH", `/Groups/${groupId}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: "add", path: "members", value: [{ value: alice.body.id }] }],
    });
    expect(await membership(t, projectId, alice.body.id)).toBe("viewer");
    const listed = await scim(
      "GET",
      `/Groups?filter=${encodeURIComponent('displayName eq "tessera:demo:viewer"')}`,
    );
    expect(listed.body.Resources[0].members).toEqual([
      expect.objectContaining({ value: alice.body.id }),
    ]);

    await scim("PATCH", `/Groups/${groupId}`, {
      schemas: [PATCH_OP],
      Operations: [{ op: "remove", path: `members[value eq "${alice.body.id}"]` }],
    });
    expect(await membership(t, projectId, alice.body.id)).toBeNull();

    // A group that isn't mapped grants nothing; deleting a mapped group removes what it granted.
    const other = await scim("POST", "/Groups", {
      displayName: "Engineering",
      members: [{ value: carol.userId }],
    });
    expect(other.status).toBe(201);
    expect(await membership(t, projectId, carol.userId)).toBe("editor");
    expect((await scim("DELETE", `/Groups/${groupId}`)).status).toBe(204);
    expect((await scim("GET", `/Groups/${groupId}`)).status).toBe(404);
    expect(await membership(t, projectId, carol.userId)).toBe("editor");
  });
});
