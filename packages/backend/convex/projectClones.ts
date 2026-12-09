import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { generateSecret } from "./lib/apiTokens";
import { audit } from "./lib/audit";
import { startClone } from "./lib/environmentClone";
import { fail } from "./lib/errors";
import { createProjectShell } from "./lib/projectSetup";

/**
 * Project clones (ORG-03, docs/PROJECTS.md): a new project made from an existing one. One
 * transaction makes the project (its system roles, the custom roles copied, the cloner as its
 * only member) and each environment with its schema and settings (locales, stages, glossary,
 * brand kit, workflows, public access, preview URLs, shared views, freezes, remote sources),
 * its aliases, and its webhooks switched off with new secrets. With content, each
 * environment's assets, entries and documents (optionally versions) follow in the background as
 * environment clones (lib/environmentClone.ts); `progress` reports them. Members other than the
 * cloner, API tokens, invitations, audit log and usage history aren't copied.
 */

/** Environments a project clone copies at most (all of them, in practice). */
const MAX_ENVIRONMENTS = 20;

export const start = mutation({
  args: {
    sourceProjectId: v.id("projects"),
    name: v.string(),
    slug: v.string(),
    includeContent: v.boolean(),
    includeVersions: v.boolean(),
  },
  returns: v.object({ projectId: v.id("projects"), slug: v.string() }),
  handler: async (ctx, args) => {
    // The whole source is read: it takes the right to administer it.
    const { userId } = await requirePermission(ctx, args.sourceProjectId, "project:admin");
    const source = await ctx.db.get(args.sourceProjectId);
    if (!source) fail("NOT_FOUND", "Project not found");
    const sourceEnvironments = await ctx.db
      .query("environments")
      .withIndex("by_project_apiId", (q) => q.eq("projectId", source._id))
      .take(MAX_ENVIRONMENTS + 1);
    if (sourceEnvironments.length > MAX_ENVIRONMENTS) {
      fail("VALIDATION_FAILED", `A clone copies at most ${MAX_ENVIRONMENTS} environments`);
    }
    const { projectId } = await createProjectShell(ctx, {
      userId,
      name: args.name,
      slug: args.slug,
      details: { clonedFrom: source.slug },
    });
    if (source.description) await ctx.db.patch(projectId, { description: source.description });

    // Custom roles, with their content rules and field access (stable model and field ids).
    const roles = await ctx.db
      .query("roles")
      .withIndex("by_project_key", (q) => q.eq("projectId", source._id))
      .take(500);
    for (const { _id, _creationTime, ...role } of roles) {
      if (!role.system) await ctx.db.insert("roles", { ...role, projectId });
    }

    // The primary environment first, so the new project has one as soon as possible.
    sourceEnvironments.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
    const environments: {
      sourceEnvironmentId: Id<"environments">;
      targetEnvironmentId: Id<"environments">;
      cloneId: Id<"environmentClones">;
    }[] = [];
    for (const environment of sourceEnvironments) {
      const { environmentId, cloneId } = await startClone(ctx, {
        source: environment,
        apiId: environment.apiId,
        displayName: environment.displayName,
        includeContent: args.includeContent,
        includeVersions: args.includeVersions,
        includeFreezes: true,
        userId,
        targetProjectId: projectId,
        isPrimary: environment.isPrimary,
      });
      environments.push({
        sourceEnvironmentId: environment._id,
        targetEnvironmentId: environmentId,
        cloneId,
      });
      // Webhooks come along switched off, with secrets of their own: receivers trust the source's.
      const webhooks = await ctx.db
        .query("webhooks")
        .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
        .take(100);
      for (const { _id, _creationTime, ...webhook } of webhooks) {
        await ctx.db.insert("webhooks", {
          ...webhook,
          projectId,
          environmentId,
          enabled: false,
          secret: generateSecret("whsec_"),
          createdBy: userId,
        });
      }
    }
    const targetOf = new Map(
      environments.map((row) => [row.sourceEnvironmentId, row.targetEnvironmentId]),
    );
    const aliases = await ctx.db
      .query("environmentAliases")
      .withIndex("by_project_name", (q) => q.eq("projectId", source._id))
      .take(100);
    const now = Date.now();
    for (const alias of aliases) {
      const environmentId = targetOf.get(alias.environmentId);
      if (!environmentId) continue;
      await ctx.db.insert("environmentAliases", {
        projectId,
        name: alias.name,
        environmentId,
        updatedBy: userId,
        updatedAt: now,
      });
    }

    await ctx.db.insert("projectClones", {
      sourceProjectId: source._id,
      targetProjectId: projectId,
      includeContent: args.includeContent,
      includeVersions: args.includeContent && args.includeVersions,
      environments,
      createdBy: userId,
    });
    const details = {
      from: source.slug,
      to: args.slug,
      content: args.includeContent,
      environments: environments.length,
    };
    await audit(ctx, {
      projectId,
      actorId: userId,
      action: "project.clone",
      targetType: "project",
      targetId: projectId,
      details,
    });
    await audit(ctx, {
      projectId: source._id,
      actorId: userId,
      action: "project.clone",
      targetType: "project",
      targetId: projectId,
      details,
    });
    return { projectId, slug: args.slug };
  },
});

const copiedV = v.object({
  assets: v.number(),
  entries: v.number(),
  documents: v.number(),
  versions: v.number(),
});

/** How the clone that made `projectId` is going; null when the project isn't a clone. */
export const progress = query({
  args: { projectId: v.id("projects") },
  returns: v.union(
    v.null(),
    v.object({
      status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
      sourceName: v.union(v.string(), v.null()),
      includeContent: v.boolean(),
      startedAt: v.number(),
      /** 0–1, by phases finished. */
      fraction: v.number(),
      environments: v.array(
        v.object({
          apiId: v.string(),
          displayName: v.string(),
          status: v.union(v.literal("running"), v.literal("done"), v.literal("failed")),
          phase: v.string(),
          copied: copiedV,
          error: v.optional(v.string()),
        }),
      ),
    }),
  ),
  handler: async (ctx, { projectId }) => {
    await requirePermission(ctx, projectId, "content:read");
    const clone = await ctx.db
      .query("projectClones")
      .withIndex("by_target", (q) => q.eq("targetProjectId", projectId))
      .first();
    if (!clone) return null;
    const source = await ctx.db.get(clone.sourceProjectId);
    const PHASES = ["assets", "entries", "documents", "done"];
    const environments = await Promise.all(
      clone.environments.map(async (row) => {
        const [environment, job] = await Promise.all([
          ctx.db.get(row.targetEnvironmentId),
          ctx.db.get(row.cloneId),
        ]);
        return {
          apiId: environment?.apiId ?? "deleted",
          displayName: environment?.displayName ?? "Deleted environment",
          status: job?.status ?? ("failed" as const),
          phase: job?.phase ?? "done",
          copied: job?.copied ?? { assets: 0, entries: 0, documents: 0, versions: 0 },
          ...(job?.error !== undefined
            ? { error: job.error }
            : job
              ? {}
              : { error: "The clone stopped: its source was deleted" }),
        };
      }),
    );
    const fraction =
      environments.length === 0
        ? 1
        : environments.reduce(
            (sum, row) =>
              sum + (row.status === "done" ? 1 : PHASES.indexOf(row.phase) / (PHASES.length - 1)),
            0,
          ) / environments.length;
    return {
      status: environments.some((row) => row.status === "failed")
        ? ("failed" as const)
        : environments.every((row) => row.status === "done")
          ? ("done" as const)
          : ("running" as const),
      sourceName: source?.name ?? null,
      includeContent: clone.includeContent,
      startedAt: clone._creationTime,
      fraction,
      environments,
    };
  },
});
