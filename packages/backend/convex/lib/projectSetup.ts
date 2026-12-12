import { SYSTEM_ROLES } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { getInstanceRole } from "./access";
import { audit } from "./audit";
import { fail } from "./errors";

/**
 * Making a project: by hand (convex/projects.ts `create`), from a saved template
 * (lib/savedTemplates.ts) or as a clone (convex/projectClones.ts). Every way starts with the same
 * shell: the project, its system roles and the creator as its owner.
 */

export const PROJECT_SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/;

/** The settings a new project's `main` environment starts with. */
export const DEFAULT_ENVIRONMENT_SETTINGS: Pick<
  Doc<"environments">,
  "defaultLocale" | "locales" | "stages"
> = {
  defaultLocale: "en",
  locales: [{ code: "en", displayName: "English", fallbacks: [] }],
  stages: [
    { apiId: "DRAFT", displayName: "Draft", color: "#64748b", system: true },
    { apiId: "PUBLISHED", displayName: "Published", color: "#16a34a", system: true },
  ],
};

/**
 * Creates a project with its system roles and `userId` as its only member (owner). Only instance
 * owners and admins create projects. Fails VALIDATION_FAILED on a bad name or slug and CONFLICT
 * when the slug is taken.
 */
export async function createProjectShell(
  ctx: MutationCtx,
  args: { userId: string; name: string; slug: string; details?: Record<string, string> },
): Promise<{ projectId: Id<"projects">; roleIds: Record<string, Id<"roles">> }> {
  const { userId, slug } = args;
  const role = await getInstanceRole(ctx, userId);
  if (role !== "owner" && role !== "admin") {
    fail("FORBIDDEN", "Only instance owners and admins can create projects");
  }
  const name = args.name.trim();
  if (name.length === 0) fail("VALIDATION_FAILED", "A project needs a name", { field: "name" });
  if (!PROJECT_SLUG_PATTERN.test(slug)) {
    fail(
      "VALIDATION_FAILED",
      "The slug must be 1-48 lowercase letters, digits or dashes, not starting or ending with a dash",
      { field: "slug" },
    );
  }
  const taken = await ctx.db
    .query("projects")
    .withIndex("by_slug", (q) => q.eq("slug", slug))
    .unique();
  if (taken) fail("CONFLICT", `The slug "${slug}" is already taken`);

  const projectId = await ctx.db.insert("projects", { slug, name, createdBy: userId });
  const roleIds: Record<string, Id<"roles">> = {};
  for (const [key, systemRole] of Object.entries(SYSTEM_ROLES)) {
    roleIds[key] = await ctx.db.insert("roles", {
      projectId,
      key,
      name: systemRole.name,
      system: true,
      permissions: [...systemRole.permissions],
    });
  }
  const ownerRoleId = roleIds.owner;
  if (!ownerRoleId) throw new Error("SYSTEM_ROLES has no owner role");
  await ctx.db.insert("projectMembers", { projectId, userId, roleId: ownerRoleId });
  await audit(ctx, {
    projectId,
    actorId: userId,
    action: "project.create",
    targetType: "project",
    targetId: projectId,
    details: { slug, ...args.details },
  });
  return { projectId, roleIds };
}

/** Adds the project's primary `main` environment, with default or given settings. */
export async function insertMainEnvironment(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  settings: Pick<
    Doc<"environments">,
    "defaultLocale" | "locales" | "stages"
  > = DEFAULT_ENVIRONMENT_SETTINGS,
): Promise<Id<"environments">> {
  return await ctx.db.insert("environments", {
    projectId,
    apiId: "main",
    displayName: "Main",
    isPrimary: true,
    schemaVersion: 0,
    ...settings,
  });
}
