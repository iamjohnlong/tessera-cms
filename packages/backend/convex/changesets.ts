import {
  applyOps,
  isDestructiveOp,
  SchemaError,
  type SchemaOp,
  type SchemaSnapshot,
  schemaOpV,
} from "@tessera/core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { loadSnapshot, saveSnapshot } from "./lib/snapshot";

const sourceV = v.union(v.literal("ui"), v.literal("code"), v.literal("agent"));
const statusV = v.union(v.literal("draft"), v.literal("applied"), v.literal("discarded"));

function applyOrFail(snapshot: SchemaSnapshot, ops: SchemaOp[]): SchemaSnapshot {
  try {
    return applyOps(snapshot, ops);
  } catch (error) {
    if (error instanceof SchemaError) {
      fail(
        "INVALID_SCHEMA",
        "The schema change is invalid",
        error.issues.map((issue) => ({ ...issue })),
      );
    }
    throw error;
  }
}

/** Validates ops against the current schema (dry run) and stores them as a draft changeset. */
export const propose = mutation({
  args: {
    environmentId: v.id("environments"),
    title: v.string(),
    source: sourceV,
    ops: v.array(schemaOpV),
  },
  returns: v.id("schemaChangesets"),
  handler: async (ctx, { environmentId, title, source, ops }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "schema:write");
    const snapshot = await loadSnapshot(ctx, environmentId);
    applyOrFail(snapshot, ops);
    return await ctx.db.insert("schemaChangesets", {
      projectId: environment.projectId,
      environmentId,
      title,
      source,
      status: "draft",
      ops,
      baseSchemaVersion: environment.schemaVersion,
      destructive: ops.some((op) => isDestructiveOp(op, snapshot)),
      createdBy: userId,
    });
  },
});

/**
 * Applies a draft changeset. Refused when the schema moved on since it was proposed, or when it
 * is destructive and not confirmed. Data clean-up runs afterwards in batched internal mutations.
 */
export const apply = mutation({
  args: { changesetId: v.id("schemaChangesets"), confirmDestructive: v.boolean() },
  returns: v.object({ schemaVersion: v.number() }),
  handler: async (ctx, { changesetId, confirmDestructive }) => {
    const changeset = await ctx.db.get(changesetId);
    if (!changeset) fail("NOT_FOUND", "Changeset not found");
    const environment = await ctx.db.get(changeset.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "schema:write");
    if (changeset.status !== "draft")
      fail("CONFLICT", `The changeset is already ${changeset.status}`);
    if (environment.schemaVersion !== changeset.baseSchemaVersion) {
      fail("STALE_CHANGESET", "The schema changed since this changeset was proposed", {
        baseSchemaVersion: changeset.baseSchemaVersion,
        schemaVersion: environment.schemaVersion,
      });
    }
    if (changeset.destructive && !confirmDestructive) {
      fail("CONFIRMATION_REQUIRED", "This changeset deletes or moves content; confirm to apply it");
    }

    const before = await loadSnapshot(ctx, environment._id);
    const after = applyOrFail(before, changeset.ops);
    await saveSnapshot(ctx, environment, after);
    const schemaVersion = environment.schemaVersion + 1;
    await ctx.db.patch(environment._id, { schemaVersion });
    await ctx.db.patch(changesetId, {
      status: "applied",
      appliedBy: userId,
      appliedAt: Date.now(),
    });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "schema.apply",
      targetType: "schemaChangeset",
      targetId: changesetId,
      details: { title: changeset.title, opCount: changeset.ops.length, schemaVersion },
    });
    await scheduleMaintenance(ctx, environment._id, before, after);
    return { schemaVersion };
  },
});

export const discard = mutation({
  args: { changesetId: v.id("schemaChangesets") },
  returns: v.null(),
  handler: async (ctx, { changesetId }) => {
    const changeset = await ctx.db.get(changesetId);
    if (!changeset) fail("NOT_FOUND", "Changeset not found");
    await requirePermission(ctx, changeset.projectId, "schema:write");
    if (changeset.status !== "draft")
      fail("CONFLICT", `The changeset is already ${changeset.status}`);
    await ctx.db.patch(changesetId, { status: "discarded" });
    return null;
  },
});

export const list = query({
  args: { environmentId: v.id("environments"), status: v.optional(statusV) },
  handler: async (ctx, { environmentId, status }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    return await ctx.db
      .query("schemaChangesets")
      .withIndex("by_env_status", (q) =>
        status
          ? q.eq("environmentId", environmentId).eq("status", status)
          : q.eq("environmentId", environmentId),
      )
      .order("desc")
      .take(50);
  },
});

/** Schedules the content clean-up that a schema change implies, from the net before/after diff. */
async function scheduleMaintenance(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  before: SchemaSnapshot,
  after: SchemaSnapshot,
): Promise<void> {
  const { maintenance } = internal;
  const afterModels = new Map(after.models.map((model) => [model.id, model]));
  for (const oldModel of before.models) {
    const newModel = afterModels.get(oldModel.id);
    if (!newModel) {
      await ctx.scheduler.runAfter(0, maintenance.purgeModel, {
        environmentId,
        modelId: oldModel.id,
        cursor: null,
      });
      continue;
    }
    const newFields = new Map(newModel.fields.map((field) => [field.id, field]));
    let searchChanged = false;
    for (const oldField of oldModel.fields) {
      const args = { environmentId, modelId: oldModel.id, fieldId: oldField.id, cursor: null };
      const newField = newFields.get(oldField.id);
      // A deleted field, or one whose type changed, keeps no compatible data.
      if (!newField || newField.type !== oldField.type) {
        await ctx.scheduler.runAfter(0, maintenance.purgeField, args);
        continue;
      }
      if (newField.searchable !== oldField.searchable) searchChanged = true;
      if (newField.localized !== oldField.localized) {
        await ctx.scheduler.runAfter(0, maintenance.relocalizeField, {
          ...args,
          toLocalized: newField.localized,
        });
      } else if (newField.filterable && !oldField.filterable) {
        await ctx.scheduler.runAfter(0, maintenance.reindexField, args);
      } else if (!newField.filterable && oldField.filterable) {
        await ctx.scheduler.runAfter(0, maintenance.purgeFieldIndex, args);
      }
    }
    if (searchChanged) {
      await ctx.scheduler.runAfter(0, maintenance.rebuildSearchText, {
        environmentId,
        modelId: oldModel.id,
        cursor: null,
      });
    }
  }
}
