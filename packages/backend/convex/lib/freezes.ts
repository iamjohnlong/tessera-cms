import { FREEZE_ACTION_LABELS, type FreezeAction, freezeBlocks } from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getInstanceRole } from "./access";
import { audit } from "./audit";
import { NEUTRAL_LOCALE } from "./entryStore";
import { fail } from "./errors";

/**
 * Content freezes (ED-11): `assertWritable` runs at the start of every write in
 * lib/entryWrites.ts, so the Studio, the content APIs, bulk actions, imports, find & replace
 * and scheduled publishes all stop at a freeze. Members whose role a freeze exempts get through
 * after overriding it (`freezes.override`, with a note that's audited) for OVERRIDE_MS.
 */

/** How long an override lets an exempt member write through a freeze. */
export const OVERRIDE_MS = 15 * 60 * 1000;

/** The role keys `userId` holds in the project: their project role, and owner/admin of the instance. */
export async function roleKeysOf(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  userId: string,
): Promise<string[]> {
  const keys: string[] = [];
  const instanceRole = await getInstanceRole(ctx, userId);
  if (instanceRole === "owner" || instanceRole === "admin") keys.push(instanceRole);
  const member = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
    .unique();
  const role = member ? await ctx.db.get(member.roleId) : null;
  if (role) keys.push(role.key);
  return keys;
}

/** The caller's override of `freeze` that's still in force, if any. */
export async function activeOverride(
  ctx: QueryCtx | MutationCtx,
  freezeId: Id<"contentFreezes">,
  userId: string,
  now: number,
): Promise<Doc<"freezeOverrides"> | null> {
  const overrides = await ctx.db
    .query("freezeOverrides")
    .withIndex("by_freeze_user", (q) => q.eq("freezeId", freezeId).eq("userId", userId))
    .collect();
  return overrides.find((override) => override.expiresAt > now) ?? null;
}

export interface FreezeCheck {
  environmentId: Id<"environments">;
  projectId: Id<"projects">;
  modelId: string;
  action: FreezeAction;
  stage?: string | undefined;
  userId: string;
}

/**
 * The freezes in force that block a write, each with whether the writer's role is exempt from
 * it and whether they've overridden it. Empty when nothing blocks it.
 */
export async function blockingFreezes(
  ctx: QueryCtx | MutationCtx,
  check: FreezeCheck,
  now = Date.now(),
): Promise<{ freeze: Doc<"contentFreezes">; exempt: boolean; overridden: boolean }[]> {
  const freezes = await ctx.db
    .query("contentFreezes")
    .withIndex("by_env", (q) => q.eq("environmentId", check.environmentId))
    .collect();
  const blocking = freezes.filter((freeze) => freezeBlocks(freeze, check, now));
  if (blocking.length === 0) return [];
  // API tokens act as no role, so they're never exempt.
  const roleKeys = check.userId.startsWith("token:")
    ? []
    : await roleKeysOf(ctx, check.projectId, check.userId);
  return await Promise.all(
    blocking.map(async (freeze) => {
      const exempt = freeze.exemptRoleKeys.some((key) => roleKeys.includes(key));
      const overridden =
        exempt && (await activeOverride(ctx, freeze._id, check.userId, now)) !== null;
      return { freeze, exempt, overridden };
    }),
  );
}

/** "until 2027-01-02 09:00 UTC", or "until it's ended" for an open-ended freeze. */
function until(freeze: Doc<"contentFreezes">): string {
  if (freeze.endsAt === undefined) return "until it's ended";
  return `until ${new Date(freeze.endsAt).toISOString().slice(0, 16).replace("T", " ")} UTC`;
}

/**
 * Fails with CONTENT_FROZEN when a freeze in force blocks the write and the writer hasn't
 * overridden it. Deleting an entry counts as editing its draft and unpublishing it from every
 * stage it's in. Writes through an override are audited.
 */
export async function assertWritable(
  ctx: MutationCtx,
  args: {
    environment: Doc<"environments">;
    modelId: string;
    action: FreezeAction | "delete";
    stage?: string | undefined;
    userId: string;
    entryId?: Id<"entries"> | undefined;
  },
): Promise<void> {
  const { environment, modelId, userId } = args;
  const now = Date.now();
  const writes: { action: FreezeAction; stage?: string | undefined }[] = [];
  if (args.action === "delete") {
    writes.push({ action: "edit", stage: "DRAFT" });
    if (args.entryId) {
      const entryId = args.entryId;
      const documents = await ctx.db
        .query("entryDocuments")
        .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entryId))
        .collect();
      for (const document of documents) {
        if (document.locale === NEUTRAL_LOCALE && document.stage !== "DRAFT") {
          writes.push({ action: "unpublish", stage: document.stage });
        }
      }
    }
  } else {
    writes.push({ action: args.action, stage: args.stage });
  }
  // Every check runs before anything is audited: a refused write leaves no trace.
  const bypassed: { freeze: Doc<"contentFreezes">; action: FreezeAction; stage?: string }[] = [];
  for (const write of writes) {
    const check = {
      environmentId: environment._id,
      projectId: environment.projectId,
      modelId,
      userId,
      ...write,
    };
    for (const { freeze, exempt, overridden } of await blockingFreezes(ctx, check, now)) {
      if (!overridden) {
        fail(
          "CONTENT_FROZEN",
          `${FREEZE_ACTION_LABELS[write.action]} is frozen ${until(freeze)} (${freeze.name})`,
          {
            freezeId: freeze._id,
            name: freeze.name,
            action: write.action,
            stage: write.stage ?? null,
            endsAt: freeze.endsAt ?? null,
            canOverride: exempt,
          },
        );
      }
      bypassed.push({ freeze, ...write });
    }
  }
  for (const { freeze, action, stage } of bypassed) {
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "freeze.bypass",
      targetType: "freeze",
      targetId: freeze._id,
      details: {
        name: freeze.name,
        action,
        stage: stage ?? null,
        modelId,
        entryId: args.entryId ?? null,
      },
    });
  }
}
