import { PERMISSIONS, type Permission } from "@tessera/core";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server";
import { requireAll, requirePermission, rolePermissions } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { projectRoles } from "./lib/roles";
import { checkPublishStages, rolePublishStages } from "./lib/stages";

/**
 * Project roles: six system roles every project starts with, plus custom roles holding any set
 * of permissions. Custom roles change for every member holding them at once.
 */

const roleV = v.object({
  _id: v.id("roles"),
  key: v.string(),
  name: v.string(),
  system: v.boolean(),
  permissions: v.array(v.string()),
  /** The stages a custom role may publish into; absent: every stage. */
  publishStages: v.optional(v.array(v.string())),
  memberCount: v.number(),
});

/** A project's roles, system roles first, with how many members hold each. */
export const list = query({
  args: { projectId: v.id("projects") },
  returns: v.array(roleV),
  handler: async (ctx, { projectId }) => {
    await requirePermission(ctx, projectId, "content:read");
    const [roles, members] = await Promise.all([
      projectRoles(ctx, projectId),
      ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) => q.eq("projectId", projectId))
        .take(1000),
    ]);
    const counts = new Map<string, number>();
    for (const member of members) counts.set(member.roleId, (counts.get(member.roleId) ?? 0) + 1);
    return roles
      .sort((a, b) => Number(b.system) - Number(a.system) || a._creationTime - b._creationTime)
      .map((role) => {
        const publishStages = rolePublishStages(role);
        return {
          _id: role._id,
          key: role.key,
          name: role.name,
          system: role.system,
          permissions: [...rolePermissions(role)],
          ...(publishStages ? { publishStages } : {}),
          memberCount: counts.get(role._id) ?? 0,
        };
      });
  },
});

const PERMISSION_SET: Partial<Record<string, Permission>> = Object.fromEntries(
  PERMISSIONS.map((permission) => [permission, permission]),
);

/** A custom role's name and permissions, checked: known permissions, always content:read. */
async function checkRole(
  ctx: QueryCtx,
  projectId: Id<"projects">,
  input: { name: string; permissions: string[] },
  except?: Id<"roles">,
): Promise<{ name: string; permissions: Permission[] }> {
  const name = input.name.trim();
  if (!name) fail("VALIDATION_FAILED", "A role needs a name");
  const unknown = input.permissions.filter((permission) => !PERMISSION_SET[permission]);
  if (unknown.length > 0) fail("VALIDATION_FAILED", `Unknown permissions: ${unknown.join(", ")}`);
  // Without content:read a member couldn't open the project at all.
  if (!input.permissions.includes("content:read")) {
    fail("VALIDATION_FAILED", "Every role can read content");
  }
  const roles = await projectRoles(ctx, projectId);
  if (roles.some((role) => role._id !== except && role.name.toLowerCase() === name.toLowerCase())) {
    fail("CONFLICT", `A role named "${name}" already exists`);
  }
  return {
    name,
    permissions: PERMISSIONS.filter((permission) => input.permissions.includes(permission)),
  };
}

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    permissions: v.array(v.string()),
    publishStages: v.optional(v.array(v.string())),
  },
  returns: v.id("roles"),
  handler: async (ctx, { projectId, publishStages, ...input }) => {
    const access = await requirePermission(ctx, projectId, "members:manage");
    const role = await checkRole(ctx, projectId, input);
    requireAll(access, role.permissions, "create this role");
    const stages = await checkPublishStages(ctx, {
      projectId,
      userId: access.userId,
      permissions: role.permissions,
      publishStages,
    });
    const roleId = await ctx.db.insert("roles", {
      projectId,
      key: `custom-${crypto.randomUUID()}`,
      system: false,
      ...role,
      ...(stages ? { publishStages: stages } : {}),
    });
    await audit(ctx, {
      projectId,
      actorId: access.userId,
      action: "role.create",
      targetType: "role",
      targetId: roleId,
      details: { ...role, ...(stages ? { publishStages: stages } : {}) },
    });
    return roleId;
  },
});

/** A custom role of a project the caller manages; system roles can't change. */
async function customRole(ctx: MutationCtx, roleId: Id<"roles">) {
  const role = await ctx.db.get(roleId);
  if (!role) fail("NOT_FOUND", "Role not found");
  const access = await requirePermission(ctx, role.projectId, "members:manage");
  if (role.system) fail("FORBIDDEN", `${role.name} is a system role; it can't change`);
  // Changing a role changes what its members can do, so it needs the caller's permissions too.
  requireAll(access, role.permissions, `change ${role.name}`);
  return { role, access };
}

export const update = mutation({
  args: {
    roleId: v.id("roles"),
    name: v.string(),
    permissions: v.array(v.string()),
    publishStages: v.optional(v.array(v.string())),
  },
  returns: v.null(),
  handler: async (ctx, { roleId, publishStages, ...input }) => {
    const { role, access } = await customRole(ctx, roleId);
    const next = await checkRole(ctx, role.projectId, input, roleId);
    requireAll(access, next.permissions, `give ${role.name} these permissions`);
    const stages = await checkPublishStages(ctx, {
      projectId: role.projectId,
      userId: access.userId,
      permissions: next.permissions,
      publishStages,
    });
    // Patching with an undefined limit removes it: the role publishes everywhere.
    await ctx.db.patch(roleId, { ...next, publishStages: stages });
    await audit(ctx, {
      projectId: role.projectId,
      actorId: access.userId,
      action: "role.update",
      targetType: "role",
      targetId: roleId,
      details: {
        before: {
          name: role.name,
          permissions: role.permissions,
          ...(role.publishStages ? { publishStages: role.publishStages } : {}),
        },
        after: { ...next, ...(stages ? { publishStages: stages } : {}) },
      },
    });
    return null;
  },
});

export const remove = mutation({
  args: { roleId: v.id("roles") },
  returns: v.null(),
  handler: async (ctx, { roleId }) => {
    const { role, access } = await customRole(ctx, roleId);
    const [members, invitations] = await Promise.all([
      ctx.db
        .query("projectMembers")
        .withIndex("by_project_user", (q) => q.eq("projectId", role.projectId))
        .take(1000),
      ctx.db
        .query("invitations")
        .withIndex("by_project", (q) => q.eq("projectId", role.projectId))
        .take(1000),
    ]);
    const holders = members.filter((member) => member.roleId === roleId).length;
    const pending = invitations.filter((invitation) => invitation.roleId === roleId).length;
    if (holders > 0 || pending > 0) {
      fail(
        "CONFLICT",
        `${role.name} is in use by ${holders} member(s) and ${pending} invitation(s): give them another role first`,
      );
    }
    await ctx.db.delete(roleId);
    await audit(ctx, {
      projectId: role.projectId,
      actorId: access.userId,
      action: "role.delete",
      targetType: "role",
      targetId: roleId,
      details: { name: role.name },
    });
    return null;
  },
});
