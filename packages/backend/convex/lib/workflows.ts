import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { rolePermissions } from "./access";
import { fail } from "./errors";
import { roleKeysOf } from "./freezes";
import { TOKEN_ACTOR } from "./webhooks";
import type { WorkflowStep } from "./workflowsSchema";

/**
 * Review workflows (WF-01). A workflow applies to some models of an environment and has ordered
 * steps; every entry of those models is in one step (`entries.workflowStepId`, the first step
 * when absent or no longer in the workflow). Steps say who may move entries into them, whether
 * drafts are editable there, and which stages moving in publishes to.
 *
 * The write path (lib/entryWrites.ts) calls two hooks from here: `assertEditable` in updateDraft
 * (a locked step refuses edits) and `assertPublishAllowed` in publishEntry (under a workflow,
 * publishing happens through steps, except for override roles). Moving entries is in
 * lib/workflowMoves.ts.
 */

/** The workflow `modelId` is in, if any. */
export async function workflowOfModel(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
  modelId: string,
): Promise<Doc<"workflows"> | null> {
  const workflows = await ctx.db
    .query("workflows")
    .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
    .collect();
  return workflows.find((workflow) => workflow.modelIds.includes(modelId)) ?? null;
}

/** The step `entry` is in: its recorded step, or the first one. */
export function currentStep(
  workflow: Doc<"workflows">,
  entry: Pick<Doc<"entries">, "workflowStepId">,
): WorkflowStep {
  const step =
    workflow.steps.find((candidate) => candidate.id === entry.workflowStepId) ?? workflow.steps[0];
  if (!step) fail("NOT_FOUND", `The workflow "${workflow.name}" has no steps`);
  return step;
}

/** The step after `step`, if any. */
export function nextStep(workflow: Doc<"workflows">, step: WorkflowStep): WorkflowStep | undefined {
  return workflow.steps[workflow.steps.findIndex((candidate) => candidate.id === step.id) + 1];
}

/** Who acts in a workflow: a member's role keys, or an API token. */
export interface WorkflowActor {
  roleKeys: string[];
  tokenId: string | null;
}

/** `actorId` (a member, or `token:<id>`) as a workflow actor. */
export async function workflowActor(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  actorId: string,
): Promise<WorkflowActor> {
  if (actorId.startsWith(TOKEN_ACTOR)) {
    return { roleKeys: [], tokenId: actorId.slice(TOKEN_ACTOR.length) };
  }
  return { roleKeys: await roleKeysOf(ctx, projectId, actorId), tokenId: null };
}

/** Whether the actor may move entries to any step, and publish outside the workflow. */
export function isOverride(workflow: Doc<"workflows">, actor: WorkflowActor): boolean {
  return (
    actor.tokenId === null && workflow.overrideRoleKeys.some((key) => actor.roleKeys.includes(key))
  );
}

/**
 * Whether the actor may move entries into `step`: a step without roles or tokens is open to
 * everyone who may edit content (checked separately).
 */
export function mayEnter(step: WorkflowStep, actor: WorkflowActor): boolean {
  if (step.roleKeys.length === 0 && step.tokenIds.length === 0) return true;
  if (actor.tokenId !== null) return step.tokenIds.some((id) => id === actor.tokenId);
  return step.roleKeys.some((key) => actor.roleKeys.includes(key));
}

/** The moves the actor may make from `from`: on to the next step, back to its return step, or (override) anywhere. */
export function allowedTargets(
  workflow: Doc<"workflows">,
  from: WorkflowStep,
  actor: WorkflowActor,
): { step: WorkflowStep; kind: "next" | "return" | "override" }[] {
  const next = nextStep(workflow, from);
  const back = workflow.steps.find((step) => step.id === from.returnToStepId);
  const moves: { step: WorkflowStep; kind: "next" | "return" | "override" }[] = [];
  if (next && mayEnter(next, actor)) moves.push({ step: next, kind: "next" });
  // Whoever may approve (move on) may also reject.
  if (back && back.id !== from.id && (mayEnter(back, actor) || (next && mayEnter(next, actor)))) {
    moves.push({ step: back, kind: "return" });
  }
  if (isOverride(workflow, actor)) {
    for (const step of workflow.steps) {
      if (step.id !== from.id && !moves.some((move) => move.step.id === step.id)) {
        moves.push({ step, kind: "override" });
      }
    }
  }
  return moves;
}

/**
 * Write-path hook (updateDraft): fails with WORKFLOW_LOCKED when the entry is in a step whose
 * drafts can't be edited. Nobody edits there, override roles included: they move it back first.
 */
export async function assertEditable(
  ctx: QueryCtx | MutationCtx,
  args: { entry: Doc<"entries">; environment: Doc<"environments"> },
): Promise<void> {
  const workflow = await workflowOfModel(ctx, args.environment._id, args.entry.modelId);
  if (!workflow) return;
  const step = currentStep(workflow, args.entry);
  if (step.editable) return;
  fail(
    "WORKFLOW_LOCKED",
    `This entry is in "${step.name}" (${workflow.name}), where it can't be edited; move it back to a step that allows editing`,
    { workflowId: workflow._id, step: { apiId: step.apiId, name: step.name } },
  );
}

/**
 * Write-path hook (publishEntry): under a workflow, entries are published by moving them into a
 * step that publishes to the stage. A publish is allowed when the entry is in a step whose
 * "publish to" stages include `toStage`, or the publisher has an override role; anything else
 * (the Publish button, the APIs, bulk actions, schedules, releases) fails with WORKFLOW_REQUIRED.
 */
export async function assertPublishAllowed(
  ctx: MutationCtx,
  args: {
    entry: Doc<"entries">;
    environment: Doc<"environments">;
    userId: string;
    toStage: string;
  },
): Promise<void> {
  const workflow = await workflowOfModel(ctx, args.environment._id, args.entry.modelId);
  if (!workflow) return;
  // The step as of now: a move records the new step before it publishes.
  const entry = (await ctx.db.get(args.entry._id)) ?? args.entry;
  const step = currentStep(workflow, entry);
  if (step.publishStages.includes(args.toStage)) return;
  if (isOverride(workflow, await workflowActor(ctx, args.environment.projectId, args.userId))) {
    return;
  }
  const publishing = workflow.steps.filter((candidate) =>
    candidate.publishStages.includes(args.toStage),
  );
  fail(
    "WORKFLOW_REQUIRED",
    publishing.length > 0
      ? `Entries of this model are published through the "${workflow.name}" workflow: move this one to "${publishing.map((candidate) => candidate.name).join('" or "')}" to publish it to ${args.toStage}`
      : `Entries of this model are published through the "${workflow.name}" workflow, and no step of it publishes to ${args.toStage}`,
    {
      workflowId: workflow._id,
      step: { apiId: step.apiId, name: step.name },
      publishSteps: publishing.map((candidate) => candidate.apiId),
    },
  );
}

/**
 * The members who act on an entry in `step`: those who may move it on to the next step (none
 * when it's the last), and who may edit content. For notifications and "Waiting for you".
 */
export async function membersActingOn(
  ctx: QueryCtx | MutationCtx,
  workflow: Doc<"workflows">,
  step: WorkflowStep,
): Promise<string[]> {
  const next = nextStep(workflow, step);
  if (!next) return [];
  const members = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", workflow.projectId))
    .take(500);
  const userIds: string[] = [];
  for (const member of members) {
    const role = await ctx.db.get(member.roleId);
    if (!role || !rolePermissions(role).includes("content:update")) continue;
    if (mayEnter(next, { roleKeys: [role.key], tokenId: null })) userIds.push(member.userId);
  }
  return userIds;
}
