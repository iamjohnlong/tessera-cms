import { describe, expect, test } from "vitest";
import { errorCode, newBackend, setupProject, signUp } from "../test/setup";
import { api } from "./_generated/api";

const page = { numItems: 50, cursor: null };

describe("instance activity", () => {
  test("owners and admins read it, filtered and newest first; members and guests can't", async () => {
    const t = newBackend();
    const { owner } = await setupProject(t);
    const { token } = await owner.mutation(api.scim.createToken, { name: "Okta" });
    const created = await t.fetch("/scim/v2/Users", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/scim+json" },
      body: JSON.stringify({ userName: "jane@example.com" }),
    });
    const jane: string = (await created.json()).id;
    await owner.mutation(api.organization.deactivate, { userId: jane });

    const all = await owner.query(api.instanceAudit.list, { paginationOpts: page });
    expect(all.page.map((entry) => entry.action)).toEqual([
      "user.deactivate",
      "user.provision",
      "scimToken.create",
    ]);
    expect(all.page[0]).toMatchObject({
      actor: { kind: "user", name: "owner" },
      targetId: jane,
      targetName: "jane@example.com",
      details: { reason: "studio" },
    });
    expect(all.page[1]?.actor).toMatchObject({ kind: "token", name: "Okta" });

    const byAction = await owner.query(api.instanceAudit.list, {
      action: "scimToken.create",
      paginationOpts: page,
    });
    expect(byAction.page.map((entry) => entry.action)).toEqual(["scimToken.create"]);
    const byActor = await owner.query(api.instanceAudit.list, {
      actorId: all.page[1]?.actor.id ?? "",
      paginationOpts: page,
    });
    expect(byActor.page.map((entry) => entry.action)).toEqual(["user.provision"]);
    const future = await owner.query(api.instanceAudit.list, {
      from: Date.now() + 60_000,
      paginationOpts: page,
    });
    expect(future.page).toEqual([]);

    const exported = await owner.action(api.instanceAudit.exportLog, { format: "csv" });
    expect(exported.rows).toBe(3);
    expect(exported.content.split("\n")[0]).toBe(
      "time,actor,actorId,actorKind,action,targetType,targetId,targetName,details",
    );

    const admin = await signUp(t, "admin");
    await admin.mutation(api.instance.ensureMember, {});
    const member = await signUp(t, "member");
    await member.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      const row = await ctx.db
        .query("instanceMembers")
        .withIndex("by_user", (q) => q.eq("userId", admin.userId))
        .unique();
      if (row) await ctx.db.patch(row._id, { role: "admin" });
    });
    expect((await admin.query(api.instanceAudit.list, { paginationOpts: page })).page).toHaveLength(
      3,
    );
    expect((await admin.query(api.instanceAudit.actors, {})).map((actor) => actor.name)).toContain(
      "Okta",
    );
    expect(await errorCode(member.query(api.instanceAudit.list, { paginationOpts: page }))).toBe(
      "FORBIDDEN",
    );
    expect(await errorCode(member.query(api.instanceAudit.actors, {}))).toBe("FORBIDDEN");
    expect(await errorCode(member.action(api.instanceAudit.exportLog, { format: "jsonl" }))).toBe(
      "FORBIDDEN",
    );
    expect(await errorCode(t.query(api.instanceAudit.list, { paginationOpts: page }))).toBe(
      "UNAUTHENTICATED",
    );
  });
});
