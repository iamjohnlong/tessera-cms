import type { Doc } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { runStepAgents } from "./agentRuns";
import { audit } from "./audit";
import { assertContentAccess } from "./contentRules";
import { describeEntry, localeChain } from "./entryView";
import { DRAFT, modelById, publishEntry } from "./entryWrites";
import { fail } from "./errors";
import { actorPermissions } from "./publishing";
import { loadSnapshot } from "./snapshot";
import { assertNotTrashed } from "./trash";
import { emitWebhookEvent, TOKEN_ACTOR } from "./webhooks";
import {
  allowedTargets,
  currentStep,
  membersActingOn,
  nextStep,
  workflowActor,
  workflowOfModel,
} from "./workflows";

/** Comments on a move are short notes, like a reviewer's reason. */
const MAX_COMMENT_LENGTH = 1000;
/** At most this many people are notified of one move. */
const MAX_NOTIFIED = 50;

/**
 * Moves an entry to another step of its model's workflow, as `actorId` (a member, or
 * `token:<id>`). The actor needs content:update (and content:publish when the step publishes),
 * the content rules' `transition` permission, and the step's own roles: entries move on to the
 * next step (whoever may enter it), back to the current step's return step (whoever may enter
 * either), or, for override roles, to any step. Moving into a step with "publish to" stages
 * publishes the draft there in the same transaction, so when publishing fails (an invalid draft,
 * a freeze) the entry stays where it was. Records the move, audits it, tells the webhooks
 * (`entry.transition`) and notifies whoever acts on the entry next.
 */
export async function moveEntryToStep(
  ctx: MutationCtx,
  args: {
    entry: Doc<"entries">;
    environment: Doc<"environments">;
    actorId: string;
    /** The target step's id or apiId. */
    step: string;
    comment?: string | undefined;
  },
): Promise<{ from: string; to: string; publishedTo: string[] }> {
  const { entry, environment, actorId } = args;
  assertNotTrashed(entry); // Trash (lib/trash.ts)
  const workflow = await workflowOfModel(ctx, environment._id, entry.modelId);
  if (!workflow) fail("VALIDATION_FAILED", "This entry's model has no workflow");
  const target = workflow.steps.find((step) => step.id === args.step || step.apiId === args.step);
  if (!target) fail("NOT_FOUND", `The workflow "${workflow.name}" has no step "${args.step}"`);
  const from = currentStep(workflow, entry);
  if (target.id === from.id) fail("CONFLICT", `The entry is already in "${from.name}"`);

  const permissions = await actorPermissions(ctx, environment, actorId);
  if (!permissions) fail("FORBIDDEN", "You no longer have access to the project");
  if (!permissions.includes("content:update")) {
    fail("FORBIDDEN", "Moving entries between workflow steps needs content:update");
  }
  if (target.publishStages.length > 0 && !permissions.includes("content:publish")) {
    fail("FORBIDDEN", `"${target.name}" publishes the entry, which needs content:publish`);
  }
  const actor = await workflowActor(ctx, environment.projectId, actorId);
  if (!allowedTargets(workflow, from, actor).some((move) => move.step.id === target.id)) {
    const next = nextStep(workflow, from);
    fail(
      "FORBIDDEN",
      next?.id === target.id || from.returnToStepId === target.id
        ? `Your role can't move entries into "${target.name}"`
        : `From "${from.name}", entries move on to the next step${from.returnToStepId ? " or back to its return step" : ""}; only override roles move them anywhere`,
    );
  }
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = modelById(snapshot, entry.modelId);
  const draft = await describeEntry(ctx, {
    entry,
    snapshot,
    stage: DRAFT,
    chain: localeChain(environment, environment.defaultLocale),
  });
  // Content permissions (lib/contentRules.ts): conditions see the draft in the default locale.
  const tokenId = actorId.startsWith(TOKEN_ACTOR)
    ? ctx.db.normalizeId("apiTokens", actorId.slice(TOKEN_ACTOR.length))
    : null;
  await assertContentAccess(ctx, {
    projectId: environment.projectId,
    environmentId: environment._id,
    principal: tokenId ? { kind: "token", tokenId } : { kind: "user", userId: actorId },
    action: "transition",
    modelId: entry.modelId,
    locale: environment.defaultLocale,
    stage: DRAFT,
    ...(draft ? { data: draft.data } : {}),
  });
  const comment = args.comment?.trim() || undefined;
  if (comment && comment.length > MAX_COMMENT_LENGTH) {
    fail("VALIDATION_FAILED", `Keep the comment under ${MAX_COMMENT_LENGTH} characters`);
  }

  // The new step first: publishing checks that the entry is in a step that publishes there.
  await ctx.db.patch(entry._id, { workflowStepId: target.id });
  for (const stage of target.publishStages) {
    const fresh = await ctx.db.get(entry._id);
    if (!fresh) fail("NOT_FOUND", "Entry not found");
    await publishEntry(ctx, { entry: fresh, environment, userId: actorId, toStage: stage });
  }
  await ctx.db.insert("entryTransitions", {
    projectId: environment.projectId,
    environmentId: environment._id,
    entryId: entry._id,
    workflowId: workflow._id,
    fromStepId: from.id,
    fromName: from.name,
    toStepId: target.id,
    toName: target.name,
    actorId,
    ...(comment ? { comment } : {}),
    publishedTo: target.publishStages,
  });
  await audit(ctx, {
    projectId: environment.projectId,
    environmentId: environment._id,
    actorId,
    action: "entry.transition",
    targetType: "entry",
    targetId: entry._id,
    details: {
      workflow: workflow.name,
      from: from.name,
      to: target.name,
      ...(comment ? { comment } : {}),
    },
  });
  await emitWebhookEvent(ctx, {
    environment,
    event: "entry.transition",
    actorId,
    // A move isn't in a stage: webhooks limited to stages hear it too.
    entry: { id: entry._id, modelId: model.id, modelApiId: model.apiId, stage: null },
    transition: {
      workflow: { id: workflow._id, name: workflow.name },
      from: { apiId: from.apiId, name: from.name },
      to: { apiId: target.apiId, name: target.name },
      comment: comment ?? null,
      publishedTo: target.publishStages,
    },
    ...(draft ? { loadData: async () => draft.data } : {}),
  });
  // Content agents: a step can run agents on entries entering it (lib/agentRuns.ts).
  await runStepAgents(ctx, { entry, environment, step: target, actorId });

  // Tell whoever acts on the entry in its new step.
  const titleField = model.fields.find((field) => field.id === model.titleFieldId);
  const titleValue = titleField ? draft?.data[titleField.apiId] : undefined;
  const title = typeof titleValue === "string" && titleValue ? `“${titleValue}”` : "an entry";
  const message = `Moved ${title} to ${target.name}${comment ? `: ${comment}` : ""}`;
  const recipients = (await membersActingOn(ctx, workflow, target)).filter(
    (userId) => userId !== actorId,
  );
  for (const userId of recipients.slice(0, MAX_NOTIFIED)) {
    await ctx.db.insert("notifications", {
      userId,
      projectId: environment.projectId,
      kind: "workflow",
      entryId: entry._id,
      message,
      actorId,
    });
  }
  return { from: from.apiId, to: target.apiId, publishedTo: target.publishStages };
}
