import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { agentFields, fieldFits, PRESETS } from "./lib/agentPresets";
import { rescheduleAgent } from "./lib/agentRuns";
import { AGENT_PRESETS, agentPresetV, agentSettingsV } from "./lib/agentsSchema";
import { audit } from "./lib/audit";
import { fail } from "./lib/errors";
import { loadSnapshot } from "./lib/snapshot";

/**
 * Settings → AI agents (docs/AGENTS.md): which built-in agents an environment uses and how:
 * models and fields, target locales, instructions, a schedule, and whether approved changes are
 * collected in a release. Seeing them needs content:read (the Studio offers enabled agents to
 * run); changing them needs settings:write.
 */

const MAX_INSTRUCTIONS = 2000;

const presetV = v.object({
  preset: agentPresetV,
  name: v.string(),
  description: v.string(),
  usesAi: v.boolean(),
  /** The environment's configuration; null until someone turns the agent on. */
  agent: v.union(
    v.null(),
    v.object({
      _id: v.id("contentAgents"),
      ...agentSettingsV.fields,
      nextRunAt: v.optional(v.number()),
      releaseId: v.optional(v.id("releases")),
      updatedAt: v.number(),
    }),
  ),
  /** Per content model: the fields the agent can work on, and those it picks by itself. */
  models: v.array(
    v.object({ modelId: v.string(), fieldIds: v.array(v.string()), detected: v.array(v.string()) }),
  ),
});

/** Every built-in agent with the environment's configuration of it. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.object({ presets: v.array(presetV), aiAvailable: v.boolean() }),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const rows = await ctx.db
      .query("contentAgents")
      .withIndex("by_env_preset", (q) => q.eq("environmentId", environment._id))
      .collect();
    const models = snapshot.models.filter((model) => model.kind !== "component");
    const none = { modelIds: [], fields: [] };
    return {
      aiAvailable: Boolean(process.env.ANTHROPIC_API_KEY),
      presets: AGENT_PRESETS.map((preset) => {
        const row = rows.find((candidate) => candidate.preset === preset);
        return {
          preset,
          name: PRESETS[preset].name,
          description: PRESETS[preset].description,
          usesAi: PRESETS[preset].usesAi,
          agent: row
            ? {
                _id: row._id,
                enabled: row.enabled,
                modelIds: row.modelIds,
                fields: row.fields,
                ...(row.instructions ? { instructions: row.instructions } : {}),
                targetLocales: row.targetLocales,
                onlyEmpty: row.onlyEmpty,
                ...(row.schedule ? { schedule: row.schedule } : {}),
                collectInRelease: row.collectInRelease,
                ...(row.staleAfterDays !== undefined ? { staleAfterDays: row.staleAfterDays } : {}),
                ...(row.readability !== undefined ? { readability: row.readability } : {}),
                ...(row.nextRunAt ? { nextRunAt: row.nextRunAt } : {}),
                ...(row.releaseId ? { releaseId: row.releaseId } : {}),
                updatedAt: row.updatedAt,
              }
            : null,
          models: models.map((model) => ({
            modelId: model.id,
            fieldIds: model.fields
              .filter((field) => fieldFits(preset, field, snapshot))
              .map((field) => field.id),
            detected: agentFields(preset, none, model, snapshot).map((field) => field.id),
          })),
        };
      }),
    };
  },
});

/** Turns an agent on or off and saves its configuration; plans its next scheduled run. */
export const save = mutation({
  args: { environmentId: v.id("environments"), preset: agentPresetV, settings: agentSettingsV },
  returns: v.id("contentAgents"),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const errors: { path: string; code: string; message: string }[] = [];
    const issue = (path: string, message: string) =>
      errors.push({ path, code: "invalid", message });
    const { settings } = args;
    const modelIds = [...new Set(settings.modelIds)];
    if (
      modelIds.some(
        (modelId) =>
          !snapshot.models.some((model) => model.id === modelId && model.kind !== "component"),
      )
    ) {
      issue("modelIds", "Choose content models of this environment");
    }
    for (const ref of settings.fields) {
      const model = snapshot.models.find((candidate) => candidate.id === ref.modelId);
      const field = model?.fields.find((candidate) => candidate.id === ref.fieldId);
      if (!field || !fieldFits(args.preset, field, snapshot)) {
        issue(
          "fields",
          `${PRESETS[args.preset].name} can't work on ${field?.displayName ?? "a field that no longer exists"}`,
        );
        break;
      }
    }
    const targetLocales = [...new Set(settings.targetLocales)];
    if (targetLocales.some((code) => !environment.locales.some((locale) => locale.code === code))) {
      issue("targetLocales", "Choose locales of this environment");
    }
    if (args.preset === "translator" && targetLocales.includes(environment.defaultLocale)) {
      issue("targetLocales", "The translator translates from the default locale into the others");
    }
    const instructions = settings.instructions?.trim();
    if (instructions && instructions.length > MAX_INSTRUCTIONS) {
      issue("instructions", `Keep the instructions under ${MAX_INSTRUCTIONS} characters`);
    }
    const { schedule } = settings;
    if (
      schedule &&
      (!Number.isInteger(schedule.hour) ||
        schedule.hour < 0 ||
        schedule.hour > 23 ||
        !Number.isInteger(schedule.minute) ||
        schedule.minute < 0 ||
        schedule.minute > 59 ||
        (schedule.frequency === "weekly" &&
          (schedule.weekday === undefined ||
            !Number.isInteger(schedule.weekday) ||
            schedule.weekday < 0 ||
            schedule.weekday > 6)))
    ) {
      issue("schedule", "Pick a time (and a weekday for weekly runs)");
    }
    const stale = settings.staleAfterDays;
    if (stale !== undefined && (!Number.isInteger(stale) || stale < 1 || stale > 3650)) {
      issue("staleAfterDays", "Use 1–3650 days");
    }
    if (errors.length > 0) {
      fail("VALIDATION_FAILED", errors[0]?.message ?? "The agent's settings are invalid", {
        errors,
      });
    }
    const values = {
      ...settings,
      modelIds,
      targetLocales,
      instructions: instructions || undefined,
      schedule: schedule
        ? {
            frequency: schedule.frequency,
            hour: schedule.hour,
            minute: schedule.minute,
            ...(schedule.frequency === "weekly" ? { weekday: schedule.weekday } : {}),
          }
        : undefined,
      updatedBy: userId,
      updatedAt: Date.now(),
    };
    const existing = await ctx.db
      .query("contentAgents")
      .withIndex("by_env_preset", (q) =>
        q.eq("environmentId", environment._id).eq("preset", args.preset),
      )
      .unique();
    let agentId = existing?._id;
    if (agentId) {
      await ctx.db.patch(agentId, values);
    } else {
      agentId = await ctx.db.insert("contentAgents", {
        projectId: environment.projectId,
        environmentId: environment._id,
        preset: args.preset,
        ...values,
      });
    }
    const agent = await ctx.db.get(agentId);
    if (agent) await rescheduleAgent(ctx, agent);
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "agent.configure",
      targetType: "agent",
      targetId: agentId,
      details: {
        agent: PRESETS[args.preset].name,
        enabled: settings.enabled,
        schedule: schedule ? `${schedule.frequency} ${schedule.hour}:${schedule.minute}` : null,
      },
    });
    return agentId;
  },
});

/**
 * Forgets an agent's configuration: its schedule stops and workflow steps stop running it. Its
 * runs and their suggestions stay until deleted.
 */
export const reset = mutation({
  args: { agentId: v.id("contentAgents") },
  returns: v.null(),
  handler: async (ctx, args) => {
    const agent = await ctx.db.get(args.agentId);
    if (!agent) fail("NOT_FOUND", "Agent not found");
    const { userId } = await requirePermission(ctx, agent.projectId, "settings:write");
    await rescheduleAgent(ctx, { ...agent, enabled: false });
    const workflows = await ctx.db
      .query("workflows")
      .withIndex("by_env", (q) => q.eq("environmentId", agent.environmentId))
      .collect();
    for (const workflow of workflows) {
      if (!workflow.steps.some((step) => step.agentIds?.includes(agent._id))) continue;
      await ctx.db.patch(workflow._id, {
        steps: workflow.steps.map((step) =>
          step.agentIds
            ? { ...step, agentIds: step.agentIds.filter((id) => id !== agent._id) }
            : step,
        ),
      });
    }
    await ctx.db.delete(agent._id);
    await audit(ctx, {
      projectId: agent.projectId,
      environmentId: agent.environmentId,
      actorId: userId,
      action: "agent.configure",
      targetType: "agent",
      targetId: agent._id,
      details: { agent: PRESETS[agent.preset].name, reset: true },
    });
    return null;
  },
});
