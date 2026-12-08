import { type Infer, v } from "convex/values";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import { findEnvironment } from "./environments";

/** The models a request without a token may read, by apiId, with the stages it may read them in. */
export type PublicModels = Readonly<Record<string, readonly string[]>>;

/**
 * Which project and environment a request without a token names: the project's slug and the
 * environment's apiId (the primary environment when absent).
 */
export const publicTargetV = v.object({ project: v.string(), environment: v.optional(v.string()) });
export type PublicTarget = Infer<typeof publicTargetV>;

/**
 * The read-only principal of a request without a token: its environment and the models that
 * environment makes public. Null when the project or environment doesn't exist or nothing in it
 * is public, so the request is answered like any other without a token and nothing leaks.
 */
export async function publicReader(
  ctx: QueryCtx,
  target: PublicTarget,
): Promise<{ environment: Doc<"environments">; models: PublicModels } | null> {
  const project = await ctx.db
    .query("projects")
    .withIndex("by_slug", (q) => q.eq("slug", target.project))
    .unique();
  if (!project) return null;
  const environment =
    target.environment === undefined
      ? (
          await ctx.db
            .query("environments")
            .withIndex("by_project_apiId", (q) => q.eq("projectId", project._id))
            .take(100)
        ).find((candidate) => candidate.isPrimary)
      : await findEnvironment(ctx, project._id, target.environment);
  if (!environment) return null;
  const row = await ctx.db
    .query("publicAccess")
    .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
    .unique();
  if (!row) return null;
  const models: Record<string, readonly string[]> = {};
  for (const entry of row.models) {
    const model = await ctx.db
      .query("models")
      .withIndex("by_env_modelId", (q) =>
        q.eq("environmentId", environment._id).eq("modelId", entry.modelId),
      )
      .unique();
    const stages = entry.stages.filter((stage) =>
      environment.stages.some((candidate) => candidate.apiId === stage),
    );
    if (model && model.kind !== "component" && stages.length > 0) models[model.apiId] = stages;
  }
  return Object.keys(models).length > 0 ? { environment, models } : null;
}

/** Every stage some public model may be read in. */
export const publicStages = (models: PublicModels) => [...new Set(Object.values(models).flat())];
