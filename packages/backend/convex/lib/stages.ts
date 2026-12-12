import { canPublishToStage, DRAFT_STAGE, STAGE_API_ID_PATTERN } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getInstanceRole } from "./access";
import { fail } from "./errors";
import { TOKEN_ACTOR } from "./webhooks";

/**
 * Per-stage publish permissions. A custom role can be limited to some stages (`publishStages`)
 * for publishing and unpublishing; system roles, instance owners and admins publish everywhere.
 * API tokens are limited by their own stage list where the Content API reads and writes.
 */

/** The stages `role` may publish into; undefined: every stage. */
export function rolePublishStages(role: Doc<"roles">): string[] | undefined {
  return role.system ? undefined : role.publishStages;
}

/** The stages `userId` may publish into in `projectId`; undefined: every stage. */
async function publishStagesOf(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  userId: string,
): Promise<string[] | undefined> {
  if (userId.startsWith(TOKEN_ACTOR)) {
    // A token publishes only into the stages it lists (DRAFT aside); a deleted token, nowhere.
    const tokenId = ctx.db.normalizeId("apiTokens", userId.slice(TOKEN_ACTOR.length));
    const token = tokenId ? await ctx.db.get(tokenId) : null;
    if (!token || token.projectId !== projectId) return [];
    return token.stages.filter((stage) => stage !== DRAFT_STAGE);
  }
  const instanceRole = await getInstanceRole(ctx, userId);
  if (instanceRole === "owner" || instanceRole === "admin") return undefined;
  const member = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
    .unique();
  const role = member ? await ctx.db.get(member.roleId) : null;
  return role ? rolePublishStages(role) : undefined;
}

/**
 * Fails with FORBIDDEN when `userId`'s role may not publish into (or unpublish from) `stage`.
 * The caller has already checked `content:publish`; this only narrows it.
 */
export async function assertCanPublishToStage(
  ctx: QueryCtx | MutationCtx,
  args: { projectId: Id<"projects">; userId: string; stage: string },
): Promise<void> {
  const allowed = await publishStagesOf(ctx, args.projectId, args.userId);
  if (!canPublishToStage(allowed, args.stage)) {
    const who = args.userId.startsWith(TOKEN_ACTOR) ? "This token" : "Your role";
    fail("FORBIDDEN", `${who} can't publish to the ${args.stage} stage`, {
      stage: args.stage,
    });
  }
}

/** The stages of `environment` (other than DRAFT) `userId` may publish into, in order. */
export async function publishableStages(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  userId: string,
): Promise<string[]> {
  const allowed = await publishStagesOf(ctx, environment.projectId, userId);
  return environment.stages
    .map((stage) => stage.apiId)
    .filter((stage) => stage !== DRAFT_STAGE && canPublishToStage(allowed, stage));
}

/**
 * A custom role's stage limit, checked: upper-case stage apiIds other than DRAFT, without
 * duplicates; dropped when the role can't publish. Nobody gives a role stages they can't publish
 * to themselves.
 */
export async function checkPublishStages(
  ctx: QueryCtx,
  args: {
    projectId: Id<"projects">;
    userId: string;
    permissions: readonly string[];
    publishStages: string[] | undefined;
  },
): Promise<string[] | undefined> {
  if (!args.permissions.includes("content:publish")) return undefined;
  const own = await publishStagesOf(ctx, args.projectId, args.userId);
  const { publishStages } = args;
  if (publishStages === undefined) {
    if (own !== undefined) {
      fail("FORBIDDEN", "You can only publish to some stages, so you can't give every stage");
    }
    return undefined;
  }
  if (publishStages.length === 0) {
    fail("VALIDATION_FAILED", "Choose at least one stage to publish to", {
      field: "publishStages",
    });
  }
  const invalid = publishStages.filter(
    (stage) => stage === DRAFT_STAGE || !STAGE_API_ID_PATTERN.test(stage),
  );
  if (invalid.length > 0) {
    fail("VALIDATION_FAILED", `Can't publish to: ${invalid.join(", ")}`, {
      field: "publishStages",
    });
  }
  const beyond = own ? publishStages.filter((stage) => !own.includes(stage)) : [];
  if (beyond.length > 0) {
    fail("FORBIDDEN", `You can't publish to ${beyond.join(", ")} yourself, so you can't give it`);
  }
  return [...new Set(publishStages)];
}
