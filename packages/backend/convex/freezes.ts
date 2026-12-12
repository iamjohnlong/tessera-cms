import { FREEZE_ACTIONS, freezeActive } from "@tessera-cms/core";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { activeOverride, OVERRIDE_MS, roleKeysOf } from "./lib/freezes";
import { mutation, query } from "./lib/functions";
import { loadSnapshot } from "./lib/snapshot";

/**
 * Content freezes of an environment (ED-11): who sees them (everyone who reads content, for the
 * banners), who manages them (settings:write), and overrides by exempt roles. The enforcement is
 * in lib/freezes.ts.
 */

const freezeActionV = v.union(...FREEZE_ACTIONS.map((action) => v.literal(action)));

const freezeFieldsV = v.object({
  name: v.string(),
  /** Absent: now. */
  startsAt: v.optional(v.number()),
  /** Absent: until someone ends it. */
  endsAt: v.optional(v.number()),
  actions: v.array(freezeActionV),
  modelIds: v.array(v.string()),
  stages: v.array(v.string()),
  exemptRoleKeys: v.array(v.string()),
});
type FreezeFields = Infer<typeof freezeFieldsV>;

const freezeV = v.object({
  _id: v.id("contentFreezes"),
  name: v.string(),
  startsAt: v.number(),
  endsAt: v.optional(v.number()),
  actions: v.array(freezeActionV),
  modelIds: v.array(v.string()),
  stages: v.array(v.string()),
  exemptRoleKeys: v.array(v.string()),
  createdBy: v.string(),
  updatedBy: v.string(),
  /** Whether the caller's role may override it. */
  canOverride: v.boolean(),
  /** Until when the caller's override lets them through, if they've overridden it. */
  overrideUntil: v.optional(v.number()),
});

async function loadEnvironment(ctx: QueryCtx | MutationCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

async function loadFreeze(ctx: QueryCtx | MutationCtx, freezeId: Id<"contentFreezes">) {
  const freeze = await ctx.db.get(freezeId);
  if (!freeze) fail("NOT_FOUND", "Freeze not found");
  return freeze;
}

/** The environment's freezes, newest start first, with what the caller may do about them. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(freezeV),
  handler: async (ctx, { environmentId }) => {
    const environment = await loadEnvironment(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const roleKeys = await roleKeysOf(ctx, environment.projectId, userId);
    const freezes = await ctx.db
      .query("contentFreezes")
      .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
      .collect();
    const now = Date.now();
    const rows = await Promise.all(
      freezes.map(async ({ _creationTime, projectId, environmentId: _, actions, ...freeze }) => {
        const canOverride = freeze.exemptRoleKeys.some((key) => roleKeys.includes(key));
        const override = canOverride ? await activeOverride(ctx, freeze._id, userId, now) : null;
        return {
          ...freeze,
          actions: FREEZE_ACTIONS.filter((action) => actions.includes(action)),
          canOverride,
          ...(override ? { overrideUntil: override.expiresAt } : {}),
        };
      }),
    );
    return rows.sort((a, b) => b.startsAt - a.startsAt);
  },
});

/** Checks a freeze's settings; fails with VALIDATION_FAILED listing each problem by field. */
async function checkFields(
  ctx: MutationCtx,
  environment: Doc<"environments">,
  fields: FreezeFields,
  now: number,
) {
  const errors: { path: string; code: string; message: string }[] = [];
  const issue = (path: string, message: string) => errors.push({ path, code: "invalid", message });
  const name = fields.name.trim();
  if (name.length === 0 || name.length > 80)
    issue("name", "Give the freeze a name of 1–80 characters");
  if (fields.actions.length === 0) issue("actions", "Choose at least one thing to block");
  const startsAt = fields.startsAt ?? now;
  if (fields.endsAt !== undefined && fields.endsAt <= startsAt) {
    issue("endsAt", "The freeze must end after it starts");
  }
  const snapshot = await loadSnapshot(ctx, environment._id);
  const unknownModel = fields.modelIds.find(
    (modelId) =>
      !snapshot.models.some((model) => model.id === modelId && model.kind !== "component"),
  );
  if (unknownModel) issue("modelIds", "Choose models of this environment");
  const unknownStage = fields.stages.find(
    (stage) => stage === "DRAFT" || !environment.stages.some((s) => s.apiId === stage),
  );
  if (unknownStage) issue("stages", "Choose published stages of this environment");
  const roles = await ctx.db
    .query("roles")
    .withIndex("by_project_key", (q) => q.eq("projectId", environment.projectId))
    .collect();
  if (fields.exemptRoleKeys.some((key) => !roles.some((role) => role.key === key))) {
    issue("exemptRoleKeys", "Choose roles of this project");
  }
  if (errors.length > 0) {
    fail("VALIDATION_FAILED", errors[0]?.message ?? "The freeze is invalid", { errors });
  }
  return {
    name,
    startsAt,
    endsAt: fields.endsAt,
    actions: [...new Set(fields.actions)],
    modelIds: [...new Set(fields.modelIds)],
    stages: [...new Set(fields.stages)],
    exemptRoleKeys: [...new Set(fields.exemptRoleKeys)],
  };
}

export const create = mutation({
  args: { environmentId: v.id("environments"), ...freezeFieldsV.fields },
  returns: v.id("contentFreezes"),
  handler: async (ctx, { environmentId, ...fields }) => {
    const environment = await loadEnvironment(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    const values = await checkFields(ctx, environment, fields, Date.now());
    const freezeId = await ctx.db.insert("contentFreezes", {
      projectId: environment.projectId,
      environmentId,
      ...values,
      createdBy: userId,
      updatedBy: userId,
    });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId,
      actorId: userId,
      action: "freeze.create",
      targetType: "freeze",
      targetId: freezeId,
      details: { name: values.name, actions: values.actions, modelIds: values.modelIds },
    });
    return freezeId;
  },
});

export const update = mutation({
  args: { freezeId: v.id("contentFreezes"), ...freezeFieldsV.fields },
  returns: v.null(),
  handler: async (ctx, { freezeId, ...fields }) => {
    const freeze = await loadFreeze(ctx, freezeId);
    const environment = await loadEnvironment(ctx, freeze.environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    const values = await checkFields(
      ctx,
      environment,
      { ...fields, startsAt: fields.startsAt ?? freeze.startsAt },
      Date.now(),
    );
    await ctx.db.replace(freezeId, {
      ...values,
      projectId: freeze.projectId,
      environmentId: freeze.environmentId,
      createdBy: freeze.createdBy,
      updatedBy: userId,
    });
    await audit(ctx, {
      projectId: freeze.projectId,
      environmentId: freeze.environmentId,
      actorId: userId,
      action: "freeze.update",
      targetType: "freeze",
      targetId: freezeId,
      details: { name: values.name, actions: values.actions, modelIds: values.modelIds },
    });
    return null;
  },
});

/** Ends a freeze now; one that hasn't started is ended before it does. */
export const end = mutation({
  args: { freezeId: v.id("contentFreezes") },
  returns: v.null(),
  handler: async (ctx, { freezeId }) => {
    const freeze = await loadFreeze(ctx, freezeId);
    const { userId } = await requirePermission(ctx, freeze.projectId, "settings:write");
    const now = Date.now();
    if (freeze.endsAt !== undefined && freeze.endsAt <= now) return null;
    await ctx.db.patch(freezeId, {
      startsAt: Math.min(freeze.startsAt, now),
      endsAt: now,
      updatedBy: userId,
    });
    await audit(ctx, {
      projectId: freeze.projectId,
      environmentId: freeze.environmentId,
      actorId: userId,
      action: "freeze.end",
      targetType: "freeze",
      targetId: freezeId,
      details: { name: freeze.name },
    });
    return null;
  },
});

export const remove = mutation({
  args: { freezeId: v.id("contentFreezes") },
  returns: v.null(),
  handler: async (ctx, { freezeId }) => {
    const freeze = await loadFreeze(ctx, freezeId);
    const { userId } = await requirePermission(ctx, freeze.projectId, "settings:write");
    const overrides = await ctx.db
      .query("freezeOverrides")
      .withIndex("by_freeze_user", (q) => q.eq("freezeId", freezeId))
      .collect();
    for (const override of overrides) await ctx.db.delete(override._id);
    await ctx.db.delete(freezeId);
    await audit(ctx, {
      projectId: freeze.projectId,
      environmentId: freeze.environmentId,
      actorId: userId,
      action: "freeze.delete",
      targetType: "freeze",
      targetId: freezeId,
      details: { name: freeze.name },
    });
    return null;
  },
});

/**
 * Lets the caller, whose role the freeze exempts, write through it for the next 15 minutes.
 * The note (why) goes into the audit log, and so does every write made through it.
 */
export const override = mutation({
  args: { freezeId: v.id("contentFreezes"), note: v.string() },
  returns: v.object({ expiresAt: v.number() }),
  handler: async (ctx, { freezeId, note }) => {
    const freeze = await loadFreeze(ctx, freezeId);
    const { userId } = await requirePermission(ctx, freeze.projectId, "content:read");
    const roleKeys = await roleKeysOf(ctx, freeze.projectId, userId);
    if (!freeze.exemptRoleKeys.some((key) => roleKeys.includes(key))) {
      fail("FORBIDDEN", `Your role can't override “${freeze.name}”`);
    }
    const reason = note.trim();
    if (reason.length === 0 || reason.length > 500) {
      fail("VALIDATION_FAILED", "Say why you're overriding the freeze (up to 500 characters)", {
        errors: [{ path: "note", code: "required", message: "Say why you're overriding it" }],
      });
    }
    const now = Date.now();
    if (!freezeActive(freeze, now)) fail("CONFLICT", `“${freeze.name}” isn't in force`);
    const expiresAt = now + OVERRIDE_MS;
    await ctx.db.insert("freezeOverrides", { freezeId, userId, note: reason, expiresAt });
    await audit(ctx, {
      projectId: freeze.projectId,
      environmentId: freeze.environmentId,
      actorId: userId,
      action: "freeze.override",
      targetType: "freeze",
      targetId: freezeId,
      details: { name: freeze.name, note: reason, expiresAt },
    });
    return { expiresAt };
  },
});
