import { SYSTEM_ROLES } from "@tessera/core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { mutation, query } from "./_generated/server";
import { getInstanceRole, requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { requireUserId } from "./lib/auth";
import { fail } from "./lib/errors";
import { loadSnapshot } from "./lib/snapshot";
import { applyTemplate, requireTemplate } from "./lib/templates";

export const PROJECT_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;

const projectV = v.object({
  _id: v.id("projects"),
  slug: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
});

const toProject = (project: Doc<"projects">) => ({
  _id: project._id,
  slug: project.slug,
  name: project.name,
  description: project.description,
});

/** Projects the caller is a member of; instance owners and admins see all of them. */
export const list = query({
  args: {},
  returns: v.array(projectV),
  handler: async (ctx) => {
    const userId = await requireUserId(ctx);
    const role = await getInstanceRole(ctx, userId);
    if (role === "owner" || role === "admin") {
      return (await ctx.db.query("projects").take(500)).map(toProject);
    }
    const memberships = await ctx.db
      .query("projectMembers")
      .withIndex("by_user", (q) => q.eq("userId", userId))
      .take(500);
    const projects = await Promise.all(memberships.map((m) => ctx.db.get(m.projectId)));
    return projects.filter((p) => p !== null).map(toProject);
  },
});

export const getBySlug = query({
  args: { slug: v.string() },
  returns: v.object({ project: projectV, permissions: v.array(v.string()) }),
  handler: async (ctx, { slug }) => {
    const project = await ctx.db
      .query("projects")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!project) fail("NOT_FOUND", "Project not found");
    const { permissions } = await requirePermission(ctx, project._id, "content:read");
    return { project: toProject(project), permissions: [...permissions] };
  },
});

/**
 * Everything the Studio's project layout needs in one subscription: the project, the caller's
 * permissions, one environment and its schema.
 */
export const workspace = query({
  args: { slug: v.string(), environmentApiId: v.string() },
  handler: async (ctx, { slug, environmentApiId }) => {
    const project = await ctx.db
      .query("projects")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (!project) fail("NOT_FOUND", "Project not found");
    const { permissions } = await requirePermission(ctx, project._id, "content:read");
    const environment = await ctx.db
      .query("environments")
      .withIndex("by_project_apiId", (q) =>
        q.eq("projectId", project._id).eq("apiId", environmentApiId),
      )
      .unique();
    if (!environment) fail("NOT_FOUND", `Environment "${environmentApiId}" not found`);
    return {
      project: toProject(project),
      permissions: [...permissions],
      environment,
      snapshot: await loadSnapshot(ctx, environment._id),
    };
  },
});

/**
 * Creates a project with its system roles and `main` environment. With `template`, the
 * environment starts with that starter template's schema and, with `sampleContent`, its entries.
 */
export const create = mutation({
  args: {
    name: v.string(),
    slug: v.string(),
    template: v.optional(v.object({ id: v.string(), sampleContent: v.boolean() })),
  },
  returns: v.id("projects"),
  handler: async (ctx, { name, slug, template }) => {
    const userId = await requireUserId(ctx);
    const role = await getInstanceRole(ctx, userId);
    if (role !== "owner" && role !== "admin") {
      fail("FORBIDDEN", "Only instance owners and admins can create projects");
    }
    const trimmedName = name.trim();
    if (trimmedName.length === 0) fail("VALIDATION_FAILED", "A project needs a name");
    if (!PROJECT_SLUG_PATTERN.test(slug)) {
      fail(
        "VALIDATION_FAILED",
        "The slug must be 1-48 lowercase letters, digits or dashes, not starting or ending with a dash",
      );
    }
    const taken = await ctx.db
      .query("projects")
      .withIndex("by_slug", (q) => q.eq("slug", slug))
      .unique();
    if (taken) fail("CONFLICT", `The slug "${slug}" is already taken`);
    const starter = template ? requireTemplate(template.id) : undefined;

    const projectId = await ctx.db.insert("projects", {
      slug,
      name: trimmedName,
      createdBy: userId,
    });
    let ownerRoleId: Id<"roles"> | undefined;
    for (const [key, systemRole] of Object.entries(SYSTEM_ROLES)) {
      const roleId = await ctx.db.insert("roles", {
        projectId,
        key,
        name: systemRole.name,
        system: true,
        permissions: [...systemRole.permissions],
      });
      if (key === "owner") ownerRoleId = roleId;
    }
    await ctx.db.insert("projectMembers", {
      projectId,
      userId,
      roleId: ownerRoleId as Id<"roles">,
    });
    const environmentId = await ctx.db.insert("environments", {
      projectId,
      apiId: "main",
      displayName: "Main",
      isPrimary: true,
      schemaVersion: 0,
      defaultLocale: "en",
      locales: [{ code: "en", displayName: "English", fallbacks: [] }],
      stages: [
        { apiId: "DRAFT", displayName: "Draft", color: "#64748b", system: true },
        { apiId: "PUBLISHED", displayName: "Published", color: "#16a34a", system: true },
      ],
    });
    await audit(ctx, {
      projectId,
      actorId: userId,
      action: "project.create",
      targetType: "project",
      targetId: projectId,
      details: { slug },
    });
    if (starter) {
      await applyTemplate(ctx, {
        environmentId,
        userId,
        template: starter,
        sampleContent: template?.sampleContent ?? false,
      });
    }
    return projectId;
  },
});

/**
 * Deletes a project. The project, its members and roles go at once, so it disappears from every
 * listing; its environments' content and its audit log are purged in background batches.
 */
export const remove = mutation({
  args: { projectId: v.id("projects"), confirmSlug: v.string() },
  returns: v.null(),
  handler: async (ctx, { projectId, confirmSlug }) => {
    await requirePermission(ctx, projectId, "project:admin");
    const project = await ctx.db.get(projectId);
    if (!project) fail("NOT_FOUND", "Project not found");
    if (confirmSlug !== project.slug) {
      fail("VALIDATION_FAILED", `Type the project slug "${project.slug}" to confirm`);
    }
    const [members, roles, tokens, invitations, environments] = await Promise.all([
      ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) => q.eq("projectId", projectId))
        .take(1000),
      ctx.db
        .query("roles")
        .withIndex("by_project_key", (q) => q.eq("projectId", projectId))
        .take(500),
      ctx.db
        .query("apiTokens")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(1000),
      ctx.db
        .query("invitations")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(1000),
      ctx.db
        .query("environments")
        .withIndex("by_project_apiId", (q) => q.eq("projectId", projectId))
        .take(100),
    ]);
    for (const row of [...members, ...roles, ...tokens, ...invitations]) {
      await ctx.db.delete(row._id);
    }
    // Entry templates (convex/entryTemplates.ts) belong to the project.
    const templates = await ctx.db
      .query("entryTemplates")
      .withIndex("by_project_model", (q) => q.eq("projectId", projectId))
      .take(1000);
    for (const template of templates) await ctx.db.delete(template._id);
    // Environment aliases, their history and clone jobs (convex/environments.ts).
    const [aliases, aliasEvents, clones] = await Promise.all([
      ctx.db
        .query("environmentAliases")
        .withIndex("by_project_name", (q) => q.eq("projectId", projectId))
        .take(100),
      ctx.db
        .query("environmentAliasEvents")
        .withIndex("by_project_alias", (q) => q.eq("projectId", projectId))
        .take(1000),
      ctx.db
        .query("environmentClones")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(1000),
    ]);
    for (const row of [...aliases, ...aliasEvents, ...clones]) await ctx.db.delete(row._id);
    await ctx.db.delete(projectId);
    for (const environment of environments) {
      await ctx.scheduler.runAfter(0, internal.maintenance.purgeEnvironment, {
        environmentId: environment._id,
      });
    }
    await ctx.scheduler.runAfter(0, internal.maintenance.purgeAuditLog, { projectId });
    return null;
  },
});
