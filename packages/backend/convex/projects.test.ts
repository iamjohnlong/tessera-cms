import { describe, expect, it } from "vitest";
import { errorCode, newBackend, signUp } from "../test/setup";
import { api } from "./_generated/api";

describe("instance membership", () => {
  it("makes the first user the owner and later users members", async () => {
    const t = newBackend();
    const alice = await signUp(t, "alice");
    const bob = await signUp(t, "bob");
    expect(await alice.mutation(api.instance.ensureMember, {})).toBe("owner");
    expect(await alice.mutation(api.instance.ensureMember, {})).toBe("owner");
    expect(await bob.mutation(api.instance.ensureMember, {})).toBe("member");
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
