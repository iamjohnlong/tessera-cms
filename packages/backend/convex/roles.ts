import {
  type ContentRule,
  contentRuleV,
  type FieldAccess,
  fieldAccessV,
  PERMISSIONS,
  type Permission,
} from "@tessera-cms/core";
import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { type Access, requireAll, requirePermission, rolePermissions } from "./lib/access";
import { audit } from "./lib/audit";
import { assertNotBroader, checkRoleAccess, roleRestrictions } from "./lib/contentRules";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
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
  /** A custom role's content rules and field access (lib/contentRules.ts). */
  contentRules: v.optional(v.array(contentRuleV)),
  fieldAccess: v.optional(v.array(fieldAccessV)),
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
          ...(!role.system && role.contentRules ? { contentRules: role.contentRules } : {}),
          ...(!role.system && role.fieldAccess ? { fieldAccess: role.fieldAccess } : {}),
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
  if (!name) fail("VALIDATION_FAILED", "A role needs a name", { field: "name" });
  const unknown = input.permissions.filter((permission) => !PERMISSION_SET[permission]);
  if (unknown.length > 0) fail("VALIDATION_FAILED", `Unknown permissions: ${unknown.join(", ")}`);
  // Without content:read a member couldn't open the project at all.
  if (!input.permissions.includes("content:read")) {
    fail("VALIDATION_FAILED", "Every role can read content");
  }
  const roles = await projectRoles(ctx, projectId);
  if (roles.some((role) => role._id !== except && role.name.toLowerCase() === name.toLowerCase())) {
    fail("CONFLICT", `A role named "${name}" already exists`, { field: "name" });
  }
  return {
    name,
    permissions: PERMISSIONS.filter((permission) => input.permissions.includes(permission)),
  };
}

const roleInputV = {
  name: v.string(),
  permissions: v.array(v.string()),
  publishStages: v.optional(v.array(v.string())),
  contentRules: v.optional(v.array(contentRuleV)),
  fieldAccess: v.optional(v.array(fieldAccessV)),
};

export interface RoleInput {
  name: string;
  permissions: string[];
  publishStages?: string[] | undefined;
  /** On update, absent keeps them as they are; [] removes them. */
  contentRules?: ContentRule[] | undefined;
  fieldAccess?: FieldAccess[] | undefined;
}

/** A custom role's key: `custom-` and a UUID. */
const CUSTOM_KEY_PATTERN = /^custom-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/**
 * Creates a custom role as `access`, who must hold members:manage and every permission and stage
 * the role gets. `key` lets config as code name the role before it exists; otherwise a new one.
 */
export async function createRole(
  ctx: MutationCtx,
  projectId: Id<"projects">,
  access: Access,
  { publishStages, contentRules, fieldAccess, key, ...input }: RoleInput & { key?: string },
): Promise<Id<"roles">> {
  const role = await checkRole(ctx, projectId, input);
  requireAll(access, role.permissions, "create this role");
  if (key !== undefined) {
    if (!CUSTOM_KEY_PATTERN.test(key)) fail("VALIDATION_FAILED", `"${key}" isn't a role key`);
    const taken = await ctx.db
      .query("roles")
      .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", key))
      .first();
    if (taken) fail("CONFLICT", `A role with the key "${key}" already exists`);
  }
  const stages = await checkPublishStages(ctx, {
    projectId,
    userId: access.userId,
    permissions: role.permissions,
    publishStages,
  });
  // Content rules and field access: checked, and no broader than the caller's own.
  const limits = await checkRoleAccess(ctx, projectId, { contentRules, fieldAccess });
  await assertNotBroader(ctx, {
    projectId,
    userId: access.userId,
    permissions: role.permissions,
    restrictions: roleRestrictions({ system: false, ...limits }),
    what: "create this role",
  });
  const roleId = await ctx.db.insert("roles", {
    projectId,
    key: key ?? `custom-${crypto.randomUUID()}`,
    system: false,
    ...role,
    ...(stages ? { publishStages: stages } : {}),
    ...limits,
  });
  await audit(ctx, {
    projectId,
    actorId: access.userId,
    action: "role.create",
    targetType: "role",
    targetId: roleId,
    details: { ...role, ...(stages ? { publishStages: stages } : {}), ...limits },
  });
  return roleId;
}

export const create = mutation({
  args: { projectId: v.id("projects"), ...roleInputV },
  returns: v.id("roles"),
  handler: async (ctx, { projectId, ...input }) => {
    const access = await requirePermission(ctx, projectId, "members:manage");
    return await createRole(ctx, projectId, access, input);
  },
});

/** Fails unless `access` may change `role`: a custom role, holding nothing `access` lacks. */
async function assertChangeable(ctx: MutationCtx, role: Doc<"roles">, access: Access) {
  if (role.system) fail("FORBIDDEN", `${role.name} is a system role; it can't change`);
  // Changing a role changes what its members can do, so it needs the caller's permissions too.
  requireAll(access, role.permissions, `change ${role.name}`);
  await assertNotBroader(ctx, {
    projectId: role.projectId,
    userId: access.userId,
    permissions: role.permissions,
    restrictions: roleRestrictions(role),
    what: `change ${role.name}`,
  });
}

/** A custom role of a project the caller manages; system roles can't change. */
async function customRole(ctx: MutationCtx, roleId: Id<"roles">) {
  const role = await ctx.db.get(roleId);
  if (!role) fail("NOT_FOUND", "Role not found");
  const access = await requirePermission(ctx, role.projectId, "members:manage");
  return { role, access };
}

/** Replaces a custom role's name, permissions and limits, as `access` (see `createRole`). */
export async function updateRole(
  ctx: MutationCtx,
  role: Doc<"roles">,
  access: Access,
  { publishStages, contentRules, fieldAccess, ...input }: RoleInput,
): Promise<void> {
  await assertChangeable(ctx, role, access);
  const roleId = role._id;
  const next = await checkRole(ctx, role.projectId, input, roleId);
  requireAll(access, next.permissions, `give ${role.name} these permissions`);
  const stages = await checkPublishStages(ctx, {
    projectId: role.projectId,
    userId: access.userId,
    permissions: next.permissions,
    publishStages,
  });
  const limits = await checkRoleAccess(ctx, role.projectId, {
    contentRules: contentRules ?? role.contentRules,
    fieldAccess: fieldAccess ?? role.fieldAccess,
  });
  await assertNotBroader(ctx, {
    projectId: role.projectId,
    userId: access.userId,
    permissions: next.permissions,
    restrictions: roleRestrictions({ system: false, ...limits }),
    what: `give ${role.name} this access`,
  });
  // Patching with an undefined limit removes it: the role publishes everywhere.
  await ctx.db.patch(roleId, {
    ...next,
    publishStages: stages,
    contentRules: limits.contentRules,
    fieldAccess: limits.fieldAccess,
  });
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
        ...(role.contentRules ? { contentRules: role.contentRules } : {}),
        ...(role.fieldAccess ? { fieldAccess: role.fieldAccess } : {}),
      },
      after: { ...next, ...(stages ? { publishStages: stages } : {}), ...limits },
    },
  });
}

export const update = mutation({
  args: { roleId: v.id("roles"), ...roleInputV },
  returns: v.null(),
  handler: async (ctx, { roleId, ...input }) => {
    const { role, access } = await customRole(ctx, roleId);
    await updateRole(ctx, role, access, input);
    return null;
  },
});

/** Deletes a custom role nobody holds, as `access` (see `createRole`). */
export async function removeRole(
  ctx: MutationCtx,
  role: Doc<"roles">,
  access: Access,
): Promise<void> {
  await assertChangeable(ctx, role, access);
  const roleId = role._id;
  const [members, invitations, tokens] = await Promise.all([
    ctx.db
      .query("projectMembers")
      .withIndex("by_project_user", (q) => q.eq("projectId", role.projectId))
      .take(1000),
    ctx.db
      .query("invitations")
      .withIndex("by_project", (q) => q.eq("projectId", role.projectId))
      .take(1000),
    ctx.db
      .query("apiTokens")
      .withIndex("by_project", (q) => q.eq("projectId", role.projectId))
      .take(1000),
  ]);
  const holders = members.filter((member) => member.roleId === roleId).length;
  const pending = invitations.filter((invitation) => invitation.roleId === roleId).length;
  // API tokens that follow the role's content rules (lib/contentRules.ts); preview tokens
  // expire on their own, and without their role they read nothing.
  const following = tokens.filter((token) => token.roleId === roleId && !token.kind).length;
  if (holders > 0 || pending > 0 || following > 0) {
    fail(
      "CONFLICT",
      `${role.name} is in use by ${holders} member(s), ${pending} invitation(s) and ${following} API token(s): move them to another role first`,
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
}

export const remove = mutation({
  args: { roleId: v.id("roles") },
  returns: v.null(),
  handler: async (ctx, { roleId }) => {
    const { role, access } = await customRole(ctx, roleId);
    await removeRole(ctx, role, access);
    return null;
  },
});
