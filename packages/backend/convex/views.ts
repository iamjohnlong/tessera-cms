import { type ModelDef, type ViewConfig, viewConfigProblems, viewConfigV } from "@tessera-cms/core";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { QueryCtx } from "./_generated/server";
import { type Access, requirePermission } from "./lib/access";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { getModelByApiId, loadSnapshot } from "./lib/snapshot";

/**
 * Saved views of a model's entry table. Everyone who can read content keeps personal views;
 * shared views, listed for the whole project, need the publish permission to create, change
 * or delete.
 */

const viewV = v.object({
  _id: v.id("contentViews"),
  name: v.string(),
  group: v.optional(v.string()),
  shared: v.boolean(),
  /** Whether the caller may change or delete it. */
  editable: v.boolean(),
  config: viewConfigV,
});

async function environmentOf(ctx: QueryCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

/** Whether someone may change a view: their own personal one, or any shared one with publish. */
const canManage = (view: { shared: boolean; ownerId: string }, access: Access) =>
  view.shared ? access.permissions.includes("content:publish") : view.ownerId === access.userId;

function checkView(args: { name: string; group?: string | undefined }) {
  const name = args.name.trim();
  if (!name || name.length > 60) {
    fail("VALIDATION_FAILED", "Name the view (up to 60 characters)", { field: "name" });
  }
  const group = args.group?.trim();
  if (group && group.length > 40) {
    fail("VALIDATION_FAILED", "Keep the group name under 40 characters", { field: "group" });
  }
  return { name, ...(group ? { group } : {}) };
}

function checkConfig(model: ModelDef, config: ViewConfig) {
  const problems = viewConfigProblems(model, config);
  if (problems.length > 0) {
    fail("VALIDATION_FAILED", problems[0] ?? "The view is invalid", {
      errors: problems.map((message) => ({ path: "config", code: "type", message })),
    });
  }
}

/** The model's shared views and the caller's own, by group then name. */
export const list = query({
  args: { environmentId: v.id("environments"), modelApiId: v.string() },
  returns: v.array(viewV),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    const access = await requirePermission(ctx, environment.projectId, "content:read");
    const model = getModelByApiId(await loadSnapshot(ctx, environment._id), args.modelApiId);
    const rows = await ctx.db
      .query("contentViews")
      .withIndex("by_env_model", (q) =>
        q.eq("environmentId", environment._id).eq("modelId", model.id),
      )
      .take(500);
    const views = rows
      .filter((row) => row.shared || row.ownerId === access.userId)
      .map((row) => ({
        _id: row._id,
        name: row.name,
        ...(row.group ? { group: row.group } : {}),
        shared: row.shared,
        editable: canManage(row, access),
        config: row.config,
      }));
    return views.sort(
      (a, b) => (a.group ?? "").localeCompare(b.group ?? "") || a.name.localeCompare(b.name),
    );
  },
});

export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    modelApiId: v.string(),
    name: v.string(),
    group: v.optional(v.string()),
    shared: v.boolean(),
    config: viewConfigV,
  },
  returns: v.id("contentViews"),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    const { userId } = await requirePermission(
      ctx,
      environment.projectId,
      args.shared ? "content:publish" : "content:read",
    );
    const model = getModelByApiId(await loadSnapshot(ctx, environment._id), args.modelApiId);
    checkConfig(model, args.config);
    return await ctx.db.insert("contentViews", {
      projectId: environment.projectId,
      environmentId: environment._id,
      modelId: model.id,
      ...checkView(args),
      shared: args.shared,
      ownerId: userId,
      config: args.config,
    });
  },
});

export const update = mutation({
  args: {
    viewId: v.id("contentViews"),
    name: v.optional(v.string()),
    group: v.optional(v.union(v.string(), v.null())),
    shared: v.optional(v.boolean()),
    config: v.optional(viewConfigV),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const view = await ctx.db.get(args.viewId);
    if (!view) fail("NOT_FOUND", "View not found");
    const access = await requirePermission(ctx, view.projectId, "content:read");
    const sharing = args.shared ?? view.shared;
    // Sharing a view, or changing a shared one, takes the publish permission.
    if (!canManage({ ...view, shared: view.shared || sharing }, access)) {
      fail(
        "FORBIDDEN",
        view.shared ? "Only editors can change shared views" : "This view isn't yours",
      );
    }
    const snapshot = await loadSnapshot(ctx, view.environmentId);
    const model = snapshot.models.find((candidate) => candidate.id === view.modelId);
    if (!model) fail("NOT_FOUND", "The view's model no longer exists");
    if (args.config) checkConfig(model, args.config);
    const group = args.group === undefined ? view.group : (args.group ?? undefined);
    const checked = checkView({ name: args.name ?? view.name, group });
    await ctx.db.replace(view._id, {
      projectId: view.projectId,
      environmentId: view.environmentId,
      modelId: view.modelId,
      ownerId: view.ownerId,
      ...checked,
      shared: sharing,
      config: args.config ?? view.config,
    });
    return null;
  },
});

export const remove = mutation({
  args: { viewId: v.id("contentViews") },
  returns: v.null(),
  handler: async (ctx, { viewId }) => {
    const view = await ctx.db.get(viewId);
    if (!view) fail("NOT_FOUND", "View not found");
    const access = await requirePermission(ctx, view.projectId, "content:read");
    if (!canManage(view, access)) {
      fail(
        "FORBIDDEN",
        view.shared ? "Only editors can delete shared views" : "This view isn't yours",
      );
    }
    await ctx.db.delete(viewId);
    return null;
  },
});
