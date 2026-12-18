import { describe, expect, it } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  newBackend,
  postModel,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx } from "./_generated/server";
import { authenticateToken } from "./lib/apiTokens";
import { RLS_EXEMPTIONS, secureMutationCtx } from "./lib/functions";
import { RLS_RULES } from "./lib/rlsRules";
import schema from "./schema";

/**
 * Row-level security (lib/functions.ts, lib/rlsRules.ts). The "leaky" handlers below stand for
 * a public function that forgot `requirePermission`: they read and write by id, with the
 * wrapped ctx a `query`/`mutation` from lib/functions.ts gets.
 */

/** Two projects of the instance owner: "demo" (with a viewer) and "other". */
async function setup(t: Backend) {
  const { owner, projectId, environmentId } = await setupProject(t);
  const otherProjectId = await owner.mutation(api.projects.create, {
    name: "Other",
    slug: "other",
  });
  const [otherEnvironment] = await owner.query(api.environments.listByProject, {
    projectId: otherProjectId,
  });
  if (!otherEnvironment) throw new Error("project has no environment");
  const viewer = await addMember(t, projectId, "viewer", "viewer");
  return { owner, viewer, projectId, environmentId, otherProjectId, otherEnvironment };
}

const secured = (ctx: MutationCtx) => ({ ...ctx, ...secureMutationCtx(ctx) });

/** Reads a project, its environments and its roles by id, like a function without checks. */
async function leakyRead(ctx: MutationCtx, projectId: Id<"projects">) {
  const db = secured(ctx).db;
  const [project, environments, roles] = await Promise.all([
    db.get(projectId),
    db
      .query("environments")
      .withIndex("by_project_apiId", (q) => q.eq("projectId", projectId))
      .collect(),
    db
      .query("roles")
      .withIndex("by_project_key", (q) => q.eq("projectId", projectId))
      .collect(),
  ]);
  return { project: project?.slug ?? null, environments: environments.length, roles: roles.length };
}

describe("row-level security", () => {
  it("has a rule for every table", () => {
    const missing = Object.keys(schema.tables).filter((table) => !Object.hasOwn(RLS_RULES, table));
    expect(missing).toEqual([]);
  });

  it("lets a member read their project's rows and nothing of other projects", async () => {
    const t = newBackend();
    const { viewer, projectId, otherProjectId } = await setup(t);
    await viewer.run(async (ctx) => {
      expect(await leakyRead(ctx, projectId)).toEqual({
        project: "demo",
        environments: 1,
        roles: 6,
      });
      expect(await leakyRead(ctx, otherProjectId)).toEqual({
        project: null,
        environments: 0,
        roles: 0,
      });
    });
  });

  it("hides another project's rows from a function that forgot its permission check", async () => {
    const t = newBackend();
    const { projectId, environmentId } = await setup(t);
    const outsider = await signUp(t, "outsider");
    await outsider.mutation(api.instance.ensureMember, {});
    await outsider.run(async (ctx) => {
      // Unwrapped, the same reads see everything: the rules make the difference.
      expect((await ctx.db.get(projectId))?.slug).toBe("demo");
      expect(await leakyRead(ctx, projectId)).toEqual({ project: null, environments: 0, roles: 0 });
      const db = secured(ctx).db;
      expect(await db.get(environmentId)).toBeNull();
      await expect(db.patch(projectId, { name: "Mine" })).rejects.toThrow();
      await expect(db.delete(environmentId)).rejects.toThrow();
      await expect(
        db.insert("auditLog", {
          projectId,
          actorId: "outsider",
          action: "entry.create",
          targetType: "entry",
          targetId: "x",
        }),
      ).rejects.toThrow();
      expect((await ctx.db.get(projectId))?.name).toBe("Demo");
    });
  });

  it("lets a member write their project's rows but not another project's", async () => {
    const t = newBackend();
    const { viewer, projectId, otherProjectId } = await setup(t);
    await viewer.run(async (ctx) => {
      const db = secured(ctx).db;
      await db.patch(projectId, { description: "Ours" });
      await expect(db.patch(otherProjectId, { description: "Theirs" })).rejects.toThrow();
      expect((await ctx.db.get(projectId))?.description).toBe("Ours");
      expect((await ctx.db.get(otherProjectId))?.description).toBeUndefined();
    });
  });

  it("lets instance owners and admins reach every project", async () => {
    const t = newBackend();
    const { owner, projectId } = await setup(t);
    const admin = await signUp(t, "admin");
    await admin.mutation(api.instance.ensureMember, {});
    await t.run(async (ctx) => {
      const member = await ctx.db
        .query("instanceMembers")
        .withIndex("by_user", (q) => q.eq("userId", admin.userId))
        .unique();
      if (member) await ctx.db.patch(member._id, { role: "admin" });
      // Neither is a member of the project itself.
      const memberships = await ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) => q.eq("projectId", projectId))
        .collect();
      for (const membership of memberships) await ctx.db.delete(membership._id);
    });
    for (const client of [owner, admin]) {
      await client.run(async (ctx) => {
        expect(await leakyRead(ctx, projectId)).toEqual({
          project: "demo",
          environments: 1,
          roles: 6,
        });
      });
    }
  });

  it("lets a verified API token reach its own project only", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId, otherProjectId } = await setup(t);
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Live",
      permissions: ["content:read"],
      stages: ["DRAFT", "PUBLISHED"],
    });
    // Signed out: nothing until a token is verified.
    await t.run(async (ctx) => {
      const wrapped = secured(ctx);
      expect(await wrapped.db.get(projectId)).toBeNull();
      expect(await authenticateToken(wrapped, "zlt_not-a-real-token-at-all")).toBeNull();
      expect(await wrapped.db.get(projectId)).toBeNull();
      expect((await authenticateToken(wrapped, token))?.projectId).toBe(projectId);
      expect(await leakyRead(ctx, otherProjectId)).toEqual({
        project: null,
        environments: 0,
        roles: 0,
      });
      expect((await wrapped.db.get(projectId))?.slug).toBe("demo");
      expect(await wrapped.db.get(otherProjectId)).toBeNull();
      await expect(wrapped.db.patch(otherProjectId, { name: "Mine" })).rejects.toThrow();
    });
    // A read in parallel with the verification waits for it (webhookListeners.sessionOf).
    await t.run(async (ctx) => {
      const wrapped = secured(ctx);
      const [verified, environment] = await Promise.all([
        authenticateToken(wrapped, token),
        wrapped.db.get(environmentId),
      ]);
      expect(verified?.projectId).toBe(projectId);
      expect(environment?._id).toBe(environmentId);
    });
    // A public query that verifies its token (the live change feed) reads the token's project.
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    await owner.mutation(api.entries.create, { environmentId, modelApiId: "Post", data: {} });
    const feed = JSON.parse(await t.query(api.changes.feed, { token }));
    expect(feed.data.length).toBeGreaterThan(0);
    expect(JSON.parse(await t.query(api.changes.feed, { token: "zlt_wrong-token-value" }))).toEqual(
      { error: { code: "UNAUTHENTICATED", message: "Invalid or expired API token" } },
    );
  });

  it("lets signed-in people see who is who, and join the instance only as members", async () => {
    const t = newBackend();
    const { owner } = await setup(t);
    const newcomer = await signUp(t, "newcomer");
    await newcomer.run(async (ctx) => {
      const db = secured(ctx).db;
      expect((await db.query("instanceMembers").collect()).length).toBe(2);
      await expect(
        db.insert("instanceMembers", { userId: newcomer.userId, role: "owner" }),
      ).rejects.toThrow();
      const joined = await db.insert("instanceMembers", {
        userId: newcomer.userId,
        role: "member",
      });
      await expect(db.patch(joined, { role: "admin" })).rejects.toThrow();
    });
    await t.run(async (ctx) => {
      expect(await secured(ctx).db.query("instanceMembers").first()).toBeNull();
    });
    expect(await owner.query(api.instance.me, {})).toMatchObject({ role: "owner" });
  });
});

/** Every function module's source, by path relative to convex/ (without generated code). */
const SOURCES: Record<string, string> = import.meta.glob(
  ["./**/*.ts", "!./**/*.test.ts", "!./_generated/**"],
  { query: "?raw", import: "default", eager: true },
);

describe("function builders", () => {
  it("builds every public query and mutation with row-level security", () => {
    expect(SOURCES["./entries.ts"]).toContain('from "./lib/functions"');
    const raw = Object.entries(SOURCES).flatMap(([path, source]) => {
      if (path === "./lib/functions.ts") return [];
      const imports = [
        ...source.matchAll(/import\s*\{([^}]*)\}\s*from\s*"(?:\.\.?\/)+_generated\/server"/g),
      ];
      const generic = /\b(queryGeneric|mutationGeneric)\b/.test(source);
      const builders = imports.some(([, names = ""]) =>
        names.split(",").some((name) => ["query", "mutation"].includes(name.trim())),
      );
      return builders || generic ? [path] : [];
    });
    expect(raw).toEqual([]);
  });

  it("builds without row-level security only the listed exemptions", () => {
    const uses = Object.entries(SOURCES).flatMap(([path, source]) => {
      const module = path.replace(/^\.\//, "").replace(/\.ts$/, "");
      const all = source.match(/\bunguarded(Query|Mutation)\(/g) ?? [];
      const named = [...source.matchAll(/export const (\w+) = unguarded(?:Query|Mutation)\(/g)];
      expect(named.length, path).toBe(all.length);
      return named.map(([, name]) => `${module}.${name}`);
    });
    expect(uses.sort()).toEqual(Object.keys(RLS_EXEMPTIONS).sort());
  });
});
