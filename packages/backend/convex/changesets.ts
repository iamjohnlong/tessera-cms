import { schemaOpV } from "@tessera-cms/core";
import { v } from "convex/values";
import { requirePermission } from "./lib/access";
import { applyChangeset, proposeChangeset } from "./lib/changesets";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";

const sourceV = v.union(v.literal("ui"), v.literal("code"), v.literal("agent"));
const statusV = v.union(v.literal("draft"), v.literal("applied"), v.literal("discarded"));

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
    return await proposeChangeset(ctx, { environment, userId, title, source, ops });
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
    return await applyChangeset(ctx, { changeset, environment, userId, confirmDestructive });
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
