import { newId, STAGE_API_ID_PATTERN } from "@tessera/core";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { entrySummaryV, summarizeEntries } from "./lib/publishing";
import { loadSnapshot } from "./lib/snapshot";
import { usernamesOf } from "./lib/users";
import { moveEntryToStep } from "./lib/workflowMoves";
import {
  allowedTargets,
  currentStep,
  isOverride,
  mayEnter,
  nextStep,
  workflowActor,
  workflowOfModel,
} from "./lib/workflows";
import { type WorkflowStep, workflowStepV } from "./lib/workflowsSchema";

/**
 * Review workflows of an environment (WF-01): who sees them (everyone who reads content: the
 * editor shows an entry's step), who manages them (settings:write), moving entries between
 * steps, and what's waiting for the caller. The enforcement is in lib/workflows.ts and the moves
 * in lib/workflowMoves.ts.
 */

const MAX_STEPS = 20;
const STEP_ID_PATTERN = /^wfs_[a-z0-9]{12}$/;
const COLOR_PATTERN = /^#[0-9a-fA-F]{6}$/;

const workflowFieldsV = v.object({
  name: v.string(),
  modelIds: v.array(v.string()),
  overrideRoleKeys: v.array(v.string()),
  steps: v.array(workflowStepV),
});
export type WorkflowFields = Infer<typeof workflowFieldsV>;

const workflowV = v.object({
  _id: v.id("workflows"),
  name: v.string(),
  modelIds: v.array(v.string()),
  overrideRoleKeys: v.array(v.string()),
  steps: v.array(workflowStepV),
  updatedBy: v.string(),
  /** Whether the caller's role may move entries to any step. */
  canOverride: v.boolean(),
});

async function loadEnvironment(ctx: QueryCtx | MutationCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

async function loadWorkflow(ctx: QueryCtx | MutationCtx, workflowId: Id<"workflows">) {
  const workflow = await ctx.db.get(workflowId);
  if (!workflow) fail("NOT_FOUND", "Workflow not found");
  return workflow;
}

async function loadEntry(ctx: QueryCtx | MutationCtx, entryId: Id<"entries">) {
  const entry = await ctx.db.get(entryId);
  if (!entry) fail("NOT_FOUND", "Entry not found");
  return { entry, environment: await loadEnvironment(ctx, entry.environmentId) };
}

/** The steps a new workflow starts with: Draft → In review → Approved (publishing). */
function defaultSteps(environment: Doc<"environments">): WorkflowStep[] {
  const [draft, review, approved] = [newId("wfs"), newId("wfs"), newId("wfs")];
  const open = { roleKeys: [], tokenIds: [] };
  return [
    {
      id: draft,
      apiId: "DRAFT",
      name: "Draft",
      color: "#64748b",
      ...open,
      editable: true,
      publishStages: [],
    },
    {
      id: review,
      apiId: "IN_REVIEW",
      name: "In review",
      color: "#d97706",
      ...open,
      editable: false,
      returnToStepId: draft,
      publishStages: [],
    },
    {
      id: approved,
      apiId: "APPROVED",
      name: "Approved",
      color: "#16a34a",
      ...open,
      editable: false,
      returnToStepId: draft,
      publishStages: environment.stages.some((stage) => stage.apiId === "PUBLISHED")
        ? ["PUBLISHED"]
        : [],
    },
  ];
}

/** Checks a workflow's settings; fails with VALIDATION_FAILED listing each problem by path. */
async function checkFields(
  ctx: MutationCtx,
  environment: Doc<"environments">,
  fields: WorkflowFields,
  workflowId: Id<"workflows"> | null,
): Promise<WorkflowFields> {
  const errors: { path: string; code: string; message: string }[] = [];
  const issue = (path: string, message: string) => errors.push({ path, code: "invalid", message });
  const name = fields.name.trim();
  if (name.length === 0 || name.length > 80) {
    issue("name", "Give the workflow a name of 1–80 characters");
  }

  const snapshot = await loadSnapshot(ctx, environment._id);
  const modelIds = [...new Set(fields.modelIds)];
  if (modelIds.length === 0) issue("modelIds", "Choose at least one model");
  if (
    modelIds.some(
      (modelId) =>
        !snapshot.models.some((model) => model.id === modelId && model.kind !== "component"),
    )
  ) {
    issue("modelIds", "Choose models of this environment");
  }
  const others = (
    await ctx.db
      .query("workflows")
      .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
      .collect()
  ).filter((other) => other._id !== workflowId);
  for (const other of others) {
    const taken = modelIds.filter((modelId) => other.modelIds.includes(modelId));
    if (taken.length > 0) {
      const names = taken.map(
        (modelId) => snapshot.models.find((model) => model.id === modelId)?.displayName ?? modelId,
      );
      issue("modelIds", `${names.join(", ")} already follow the workflow "${other.name}"`);
    }
  }

  const roles = await ctx.db
    .query("roles")
    .withIndex("by_project_key", (q) => q.eq("projectId", environment.projectId))
    .collect();
  const roleExists = (key: string) => roles.some((role) => role.key === key);
  if (fields.overrideRoleKeys.some((key) => !roleExists(key))) {
    issue("overrideRoleKeys", "Choose roles of this project");
  }

  if (fields.steps.length < 2 || fields.steps.length > MAX_STEPS) {
    issue("steps", `A workflow has 2–${MAX_STEPS} steps`);
  }
  const steps = fields.steps.map((step) => ({
    ...step,
    name: step.name.trim(),
    roleKeys: [...new Set(step.roleKeys)],
    tokenIds: [...new Set(step.tokenIds)],
    publishStages: [...new Set(step.publishStages)],
  }));
  for (const [index, step] of steps.entries()) {
    const path = `steps.${index}`;
    if (!STEP_ID_PATTERN.test(step.id) || steps.findIndex((s) => s.id === step.id) !== index) {
      issue(`${path}.id`, "Each step needs its own id");
    }
    if (step.name.length === 0 || step.name.length > 40) {
      issue(`${path}.name`, "Give the step a name of 1–40 characters");
    }
    if (!STAGE_API_ID_PATTERN.test(step.apiId)) {
      issue(`${path}.apiId`, "Use upper-case letters, digits and _, starting with a letter");
    } else if (steps.findIndex((s) => s.apiId === step.apiId) !== index) {
      issue(`${path}.apiId`, `Another step's API ID is ${step.apiId}`);
    }
    if (!COLOR_PATTERN.test(step.color)) issue(`${path}.color`, "Use a hex color like #d97706");
    if (step.roleKeys.some((key) => !roleExists(key))) {
      issue(`${path}.roleKeys`, "Choose roles of this project");
    }
    for (const tokenId of step.tokenIds) {
      const token = await ctx.db.get(tokenId);
      if (!token || token.environmentId !== environment._id || token.kind !== undefined) {
        issue(`${path}.tokenIds`, "Choose API tokens of this environment");
        break;
      }
    }
    if (
      step.returnToStepId !== undefined &&
      (step.returnToStepId === step.id || !steps.some((s) => s.id === step.returnToStepId))
    ) {
      issue(`${path}.returnToStepId`, "Send back to another step of this workflow");
    }
    if (
      step.publishStages.some(
        (stage) => stage === "DRAFT" || !environment.stages.some((s) => s.apiId === stage),
      )
    ) {
      issue(`${path}.publishStages`, "Choose published stages of this environment");
    }
    // Content agents run on entering the step (lib/agentRuns.ts): agents of this environment.
    for (const agentId of step.agentIds ?? []) {
      const agent = await ctx.db.get(agentId);
      if (!agent || agent.environmentId !== environment._id) {
        issue(`${path}.agentIds`, "Choose AI agents of this environment");
        break;
      }
    }
  }
  if (steps[0] && !steps[0].editable) {
    issue("steps.0.editable", "New entries start in the first step, so it must allow editing");
  }
  if (errors.length > 0) {
    fail("VALIDATION_FAILED", errors[0]?.message ?? "The workflow is invalid", { errors });
  }
  return { name, modelIds, overrideRoleKeys: [...new Set(fields.overrideRoleKeys)], steps };
}

/** The environment's workflows, with whether the caller may override each. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(workflowV),
  handler: async (ctx, { environmentId }) => {
    const environment = await loadEnvironment(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const actor = await workflowActor(ctx, environment.projectId, userId);
    const workflows = await ctx.db
      .query("workflows")
      .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
      .collect();
    return workflows.map((workflow) => ({
      _id: workflow._id,
      name: workflow.name,
      modelIds: workflow.modelIds,
      overrideRoleKeys: workflow.overrideRoleKeys,
      steps: workflow.steps,
      updatedBy: workflow.updatedBy,
      canOverride: isOverride(workflow, actor),
    }));
  },
});

/** Adds a workflow as `actorId`, who may change settings. */
export async function createWorkflow(
  ctx: MutationCtx,
  environment: Doc<"environments">,
  actorId: string,
  fields: WorkflowFields,
): Promise<Id<"workflows">> {
  const values = await checkFields(ctx, environment, fields, null);
  const workflowId = await ctx.db.insert("workflows", {
    projectId: environment.projectId,
    environmentId: environment._id,
    ...values,
    createdBy: actorId,
    updatedBy: actorId,
  });
  await audit(ctx, {
    projectId: environment.projectId,
    environmentId: environment._id,
    actorId,
    action: "workflow.create",
    targetType: "workflow",
    targetId: workflowId,
    details: { name: values.name, steps: values.steps.map((step) => step.name) },
  });
  return workflowId;
}

export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    name: v.string(),
    modelIds: v.array(v.string()),
    overrideRoleKeys: v.array(v.string()),
    /** Absent: Draft → In review → Approved, publishing to PUBLISHED. */
    steps: v.optional(v.array(workflowStepV)),
  },
  returns: v.id("workflows"),
  handler: async (ctx, { environmentId, steps, ...fields }) => {
    const environment = await loadEnvironment(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    return await createWorkflow(ctx, environment, userId, {
      ...fields,
      steps: steps ?? defaultSteps(environment),
    });
  },
});

/**
 * Replaces a workflow's settings as `actorId`. Entries in a step that's removed go back to the
 * first step; models taken out of it are no longer under a workflow.
 */
export async function updateWorkflow(
  ctx: MutationCtx,
  workflow: Doc<"workflows">,
  actorId: string,
  fields: WorkflowFields,
): Promise<void> {
  const environment = await loadEnvironment(ctx, workflow.environmentId);
  const values = await checkFields(ctx, environment, fields, workflow._id);
  await ctx.db.patch(workflow._id, { ...values, updatedBy: actorId });
  await audit(ctx, {
    projectId: workflow.projectId,
    environmentId: workflow.environmentId,
    actorId,
    action: "workflow.update",
    targetType: "workflow",
    targetId: workflow._id,
    details: { name: values.name, steps: values.steps.map((step) => step.name) },
  });
}

export const update = mutation({
  args: { workflowId: v.id("workflows"), ...workflowFieldsV.fields },
  returns: v.null(),
  handler: async (ctx, { workflowId, ...fields }) => {
    const workflow = await loadWorkflow(ctx, workflowId);
    const { userId } = await requirePermission(ctx, workflow.projectId, "settings:write");
    await updateWorkflow(ctx, workflow, userId, fields);
    return null;
  },
});

/** Deletes a workflow: its models publish directly again. Past moves stay in entries' history. */
export async function removeWorkflow(
  ctx: MutationCtx,
  workflow: Doc<"workflows">,
  actorId: string,
): Promise<void> {
  await ctx.db.delete(workflow._id);
  await audit(ctx, {
    projectId: workflow.projectId,
    environmentId: workflow.environmentId,
    actorId,
    action: "workflow.delete",
    targetType: "workflow",
    targetId: workflow._id,
    details: { name: workflow.name },
  });
}

export const remove = mutation({
  args: { workflowId: v.id("workflows") },
  returns: v.null(),
  handler: async (ctx, { workflowId }) => {
    const workflow = await loadWorkflow(ctx, workflowId);
    const { userId } = await requirePermission(ctx, workflow.projectId, "settings:write");
    await removeWorkflow(ctx, workflow, userId);
    return null;
  },
});

const transitionV = v.object({
  _id: v.id("entryTransitions"),
  from: v.string(),
  to: v.string(),
  actor: v.union(v.string(), v.null()),
  /** The actor is an API token. */
  byToken: v.boolean(),
  comment: v.union(v.string(), v.null()),
  publishedTo: v.array(v.string()),
  at: v.number(),
});

/**
 * An entry's place in its model's workflow: the steps, the one it's in, where the caller may
 * move it, and its moves so far (newest first). Null when the model has no workflow.
 */
export const entryState = query({
  args: { entryId: v.id("entries") },
  returns: v.union(
    v.null(),
    v.object({
      workflowId: v.id("workflows"),
      name: v.string(),
      steps: v.array(workflowStepV),
      currentStepId: v.string(),
      moves: v.array(
        v.object({
          stepId: v.string(),
          kind: v.union(v.literal("next"), v.literal("return"), v.literal("override")),
        }),
      ),
      canOverride: v.boolean(),
      history: v.array(transitionV),
    }),
  ),
  handler: async (ctx, { entryId }) => {
    const { entry, environment } = await loadEntry(ctx, entryId);
    const { userId, permissions } = await requirePermission(
      ctx,
      environment.projectId,
      "content:read",
    );
    const workflow = await workflowOfModel(ctx, environment._id, entry.modelId);
    if (!workflow) return null;
    const actor = await workflowActor(ctx, environment.projectId, userId);
    const step = currentStep(workflow, entry);
    const mayMove = permissions.includes("content:update");
    const moves = mayMove
      ? allowedTargets(workflow, step, actor)
          .filter(
            (move) =>
              move.step.publishStages.length === 0 || permissions.includes("content:publish"),
          )
          .map((move) => ({ stepId: move.step.id, kind: move.kind }))
      : [];
    const transitions = await ctx.db
      .query("entryTransitions")
      .withIndex("by_entry", (q) => q.eq("entryId", entryId))
      .order("desc")
      .take(30);
    const names = await usernamesOf(
      ctx,
      transitions.filter((row) => !row.actorId.startsWith("token:")).map((row) => row.actorId),
    );
    return {
      workflowId: workflow._id,
      name: workflow.name,
      steps: workflow.steps,
      currentStepId: step.id,
      moves,
      canOverride: isOverride(workflow, actor),
      history: transitions.map((row) => ({
        _id: row._id,
        from: row.fromName,
        to: row.toName,
        actor: names.get(row.actorId) ?? null,
        byToken: row.actorId.startsWith("token:"),
        comment: row.comment ?? null,
        publishedTo: row.publishedTo,
        at: row._creationTime,
      })),
    };
  },
});

/** Moves an entry to a step (by id or apiId) of its workflow, with an optional comment. */
export const move = mutation({
  args: { entryId: v.id("entries"), step: v.string(), comment: v.optional(v.string()) },
  returns: v.object({ from: v.string(), to: v.string(), publishedTo: v.array(v.string()) }),
  handler: async (ctx, args) => {
    const { entry, environment } = await loadEntry(ctx, args.entryId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:update");
    return await moveEntryToStep(ctx, {
      entry,
      environment,
      actorId: userId,
      step: args.step,
      comment: args.comment,
    });
  },
});

/** At most this many entries in "Waiting for you". */
const WAITING_LIMIT = 20;

/**
 * Entries waiting for the caller: in a step past the first whose next step the caller may move
 * them into. Most recently moved first.
 */
export const waiting = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(
    v.object({
      entry: entrySummaryV,
      workflowName: v.string(),
      step: v.object({ name: v.string(), color: v.string() }),
      next: v.string(),
      since: v.number(),
    }),
  ),
  handler: async (ctx, { environmentId }) => {
    const environment = await loadEnvironment(ctx, environmentId);
    const { userId, permissions } = await requirePermission(
      ctx,
      environment.projectId,
      "content:read",
    );
    if (!permissions.includes("content:update")) return [];
    const actor = await workflowActor(ctx, environment.projectId, userId);
    const workflows = await ctx.db
      .query("workflows")
      .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
      .collect();
    const found: {
      entry: Doc<"entries">;
      workflow: Doc<"workflows">;
      step: WorkflowStep;
      next: WorkflowStep;
    }[] = [];
    for (const workflow of workflows) {
      for (const step of workflow.steps.slice(1)) {
        const next = nextStep(workflow, step);
        if (!next || !mayEnter(next, actor)) continue;
        if (next.publishStages.length > 0 && !permissions.includes("content:publish")) continue;
        const entries = await ctx.db
          .query("entries")
          .withIndex("by_env_workflowStep", (q) =>
            q.eq("environmentId", environmentId).eq("workflowStepId", step.id),
          )
          .take(WAITING_LIMIT);
        for (const entry of entries) {
          if (entry.deletedAt === undefined && workflow.modelIds.includes(entry.modelId)) {
            found.push({ entry, workflow, step, next });
          }
        }
      }
    }
    // When each arrived in its step: its latest move.
    const arrivals = await Promise.all(
      found.map(async ({ entry }) => {
        const last = await ctx.db
          .query("entryTransitions")
          .withIndex("by_entry", (q) => q.eq("entryId", entry._id))
          .order("desc")
          .first();
        return last?._creationTime ?? entry.updatedAt;
      }),
    );
    const ordered = found
      .map((item, index) => ({ ...item, since: arrivals[index] ?? 0 }))
      .sort((a, b) => b.since - a.since)
      .slice(0, WAITING_LIMIT);
    const snapshot = await loadSnapshot(ctx, environment._id);
    const summaries = await summarizeEntries(
      ctx,
      environment,
      snapshot,
      ordered.map((item) => item.entry._id),
    );
    return ordered.flatMap((item) => {
      const summary = summaries.get(item.entry._id);
      return summary
        ? [
            {
              entry: summary,
              workflowName: item.workflow.name,
              step: { name: item.step.name, color: item.step.color },
              next: item.next.name,
              since: item.since,
            },
          ]
        : [];
    });
  },
});
