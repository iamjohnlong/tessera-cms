import { API_ID_PATTERN, DEFAULT_MAX_VARIANTS, MAX_VARIANTS_LIMIT } from "@tessera-cms/core";
import { v } from "convex/values";
import type { Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { cacheTag, enqueuePurge } from "./lib/delivery";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { maxVariantsOf } from "./lib/variants";

/**
 * Segments (PERS-01, docs/VARIANTS.md): the audiences an environment's entry variants target.
 * Content API reads name them by apiId (`segments: ["vip"]`). Members who can change settings
 * manage them; anyone who can read content lists them.
 */

const MAX_NAME_LENGTH = 80;
const MAX_DESCRIPTION_LENGTH = 500;

const segmentV = v.object({
  id: v.id("segments"),
  apiId: v.string(),
  name: v.string(),
  description: v.union(v.string(), v.null()),
  updatedAt: v.number(),
});

async function loadEnvironment(ctx: QueryCtx | MutationCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

async function loadSegment(ctx: MutationCtx, segmentId: Id<"segments">) {
  const segment = await ctx.db.get(segmentId);
  if (!segment) fail("NOT_FOUND", "Segment not found");
  const environment = await loadEnvironment(ctx, segment.environmentId);
  return { segment, environment };
}

function checkTexts(args: { apiId?: string; name?: string; description?: string | null }) {
  if (args.apiId !== undefined && !API_ID_PATTERN.test(args.apiId)) {
    fail(
      "VALIDATION_FAILED",
      "An apiId starts with a letter and has only letters, digits and underscores (64 at most)",
      { field: "apiId" },
    );
  }
  if (args.name !== undefined && (!args.name.trim() || args.name.length > MAX_NAME_LENGTH)) {
    fail("VALIDATION_FAILED", `A name has 1 to ${MAX_NAME_LENGTH} characters`, { field: "name" });
  }
  if (args.description && args.description.length > MAX_DESCRIPTION_LENGTH) {
    fail("VALIDATION_FAILED", `A description has at most ${MAX_DESCRIPTION_LENGTH} characters`, {
      field: "description",
    });
  }
}

async function assertApiIdFree(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  apiId: string,
): Promise<void> {
  const taken = await ctx.db
    .query("segments")
    .withIndex("by_env_apiId", (q) => q.eq("environmentId", environmentId).eq("apiId", apiId))
    .first();
  if (taken) fail("CONFLICT", `A segment "${apiId}" already exists`, { field: "apiId" });
}

/** The environment's segments, by name. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(segmentV),
  handler: async (ctx, { environmentId }) => {
    const environment = await loadEnvironment(ctx, environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const rows = await ctx.db
      .query("segments")
      .withIndex("by_env_apiId", (q) => q.eq("environmentId", environmentId))
      .collect();
    return rows
      .map((row) => ({
        id: row._id,
        apiId: row.apiId,
        name: row.name,
        description: row.description ?? null,
        updatedAt: row.updatedAt,
      }))
      .sort((a, b) => a.name.localeCompare(b.name));
  },
});

export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    apiId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
  },
  returns: v.id("segments"),
  handler: async (ctx, args) => {
    const environment = await loadEnvironment(ctx, args.environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    checkTexts(args);
    await assertApiIdFree(ctx, environment._id, args.apiId);
    const description = args.description?.trim();
    const segmentId = await ctx.db.insert("segments", {
      projectId: environment.projectId,
      environmentId: environment._id,
      apiId: args.apiId,
      name: args.name.trim(),
      ...(description ? { description } : {}),
      createdBy: userId,
      updatedAt: Date.now(),
    });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "segment.create",
      targetType: "segment",
      targetId: segmentId,
      details: { apiId: args.apiId, name: args.name.trim() },
    });
    return segmentId;
  },
});

/**
 * Renames a segment or changes its apiId. Reads name segments by apiId, so a new apiId changes
 * what cached reads would answer: the environment's cached reads are purged.
 */
export const update = mutation({
  args: {
    segmentId: v.id("segments"),
    apiId: v.optional(v.string()),
    name: v.optional(v.string()),
    description: v.optional(v.union(v.string(), v.null())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { segment, environment } = await loadSegment(ctx, args.segmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    checkTexts(args);
    const renamed = args.apiId !== undefined && args.apiId !== segment.apiId;
    if (renamed && args.apiId) await assertApiIdFree(ctx, environment._id, args.apiId);
    const description = args.description?.trim();
    await ctx.db.patch(segment._id, {
      ...(args.apiId !== undefined ? { apiId: args.apiId } : {}),
      ...(args.name !== undefined ? { name: args.name.trim() } : {}),
      ...(args.description !== undefined ? { description: description || undefined } : {}),
      updatedAt: Date.now(),
    });
    if (renamed) {
      await enqueuePurge(
        ctx,
        environment._id,
        [cacheTag.environment(environment._id)],
        "segment.update",
      );
    }
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "segment.update",
      targetType: "segment",
      targetId: segment._id,
      details: { apiId: args.apiId ?? segment.apiId, ...(renamed ? { from: segment.apiId } : {}) },
    });
    return null;
  },
});

/**
 * Deletes a segment. Variants that targeted it keep their other segments (one left with none
 * matches no read until it gets one); the environment's cached reads are purged.
 */
export const remove = mutation({
  args: { segmentId: v.id("segments") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { segment, environment } = await loadSegment(ctx, args.segmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    await ctx.db.delete(segment._id);
    await enqueuePurge(
      ctx,
      environment._id,
      [cacheTag.environment(environment._id)],
      "segment.delete",
    );
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "segment.delete",
      targetType: "segment",
      targetId: segment._id,
      details: { apiId: segment.apiId, name: segment.name },
    });
    return null;
  },
});

/** How many variants an entry may have here, the default and the highest limit allowed. */
export const settings = query({
  args: { environmentId: v.id("environments") },
  returns: v.object({
    maxVariantsPerEntry: v.number(),
    defaultMax: v.number(),
    limit: v.number(),
  }),
  handler: async (ctx, { environmentId }) => {
    const environment = await loadEnvironment(ctx, environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    return {
      maxVariantsPerEntry: await maxVariantsOf(ctx, environmentId),
      defaultMax: DEFAULT_MAX_VARIANTS,
      limit: MAX_VARIANTS_LIMIT,
    };
  },
});

/** Sets how many variants one entry may have; entries above a lowered limit keep theirs. */
export const updateSettings = mutation({
  args: { environmentId: v.id("environments"), maxVariantsPerEntry: v.number() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const environment = await loadEnvironment(ctx, args.environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    const max = args.maxVariantsPerEntry;
    if (!Number.isInteger(max) || max < 1 || max > MAX_VARIANTS_LIMIT) {
      fail("VALIDATION_FAILED", `The limit is a whole number from 1 to ${MAX_VARIANTS_LIMIT}`, {
        field: "maxVariantsPerEntry",
      });
    }
    const row = await ctx.db
      .query("variantSettings")
      .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
      .unique();
    if (row) await ctx.db.patch(row._id, { maxVariantsPerEntry: max });
    else {
      await ctx.db.insert("variantSettings", {
        environmentId: environment._id,
        maxVariantsPerEntry: max,
      });
    }
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "variants.settings",
      targetType: "environment",
      targetId: environment._id,
      details: { maxVariantsPerEntry: max },
    });
    return null;
  },
});
