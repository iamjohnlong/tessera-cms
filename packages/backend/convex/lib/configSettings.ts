import {
  type ContentRule,
  contentRuleV,
  type FieldAccess,
  fieldAccessV,
  PERMISSIONS,
  type Permission,
} from "@tessera-cms/core";
import { type Infer, v } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { createPreviewUrl, removePreviewUrl, updatePreviewUrl } from "../previews";
import { createRole, removeRole, updateRole } from "../roles";
import { createStage, removeStage, reorderStages, updateStage } from "../stages";
import { removeValidator, saveValidator } from "../validators";
import { createWebhook, removeWebhook, updateWebhook } from "../webhooks";
import { createWorkflow, removeWorkflow, updateWorkflow } from "../workflows";
import type { Access } from "./access";
import { hashToken } from "./apiTokens";
import { loadValidators } from "./customValidators";
import { validatorRunOnV } from "./customValidatorsSchema";
import { setLocales } from "./environments";
import { fail } from "./errors";
import { projectRoles } from "./roles";
import { type WorkflowStep, workflowStepV } from "./workflowsSchema";

/**
 * Config as code beyond the schema (ENV-05): an environment's settings as `tessera pull` reads
 * them, a hash per section so a plan can't be applied over changes it didn't see, and the
 * changes `tessera apply` sends. Every change runs the same checks and audit as the Studio's
 * mutations (they share the functions), as the API token.
 */

export const SETTINGS_SECTIONS = [
  "locales",
  "stages",
  "roles",
  "webhooks",
  "workflows",
  "previewUrls",
  // Custom validators (FS-07, convex/validators.ts).
  "validators",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

/** What a section needs of a token to change; reading every section needs settings:read. */
const SECTION_PERMISSION: Record<SettingsSection, Permission> = {
  locales: "settings:write",
  stages: "settings:write",
  roles: "members:manage",
  webhooks: "settings:write",
  workflows: "settings:write",
  previewUrls: "settings:write",
  validators: "schema:write",
};

/** An environment's settings, by section, as `GET /management/v1/settings` returns them. */
export interface Settings {
  locales: {
    defaultLocale: string;
    locales: { code: string; displayName: string; fallbacks: string[] }[];
  };
  stages: { apiId: string; displayName: string; color: string; system: boolean }[];
  /** The project's custom roles (roles are project-wide). */
  roles: {
    key: string;
    name: string;
    permissions: string[];
    publishStages?: string[];
    contentRules?: ContentRule[];
    fieldAccess?: FieldAccess[];
  }[];
  webhooks: {
    id: string;
    name: string;
    url: string;
    enabled: boolean;
    events: string[];
    modelIds: string[];
    stages: string[];
    includePayload: boolean;
    /** SHA-256 of the signing secret, hex: tells whether it matches, without revealing it. */
    secretSha256: string;
  }[];
  workflows: {
    id: string;
    name: string;
    modelIds: string[];
    overrideRoleKeys: string[];
    steps: WorkflowStep[];
  }[];
  previewUrls: { id: string; modelId: string; name: string; template: string }[];
  validators: {
    id: string;
    name: string;
    description?: string;
    source: string;
    runOn: { draft: boolean; publish: boolean };
  }[];
}

/** The environment's settings, by section; ids are the stored ones. */
export async function readSettings(
  ctx: QueryCtx,
  environment: Doc<"environments">,
): Promise<Settings> {
  const [roles, webhooks, workflows, previewUrls, validators] = await Promise.all([
    projectRoles(ctx, environment.projectId),
    // `tessera listen` sessions are temporary, not configuration.
    ctx.db
      .query("webhooks")
      .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
      .filter((q) => q.eq(q.field("listener"), undefined))
      .take(100),
    ctx.db
      .query("workflows")
      .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
      .take(100),
    ctx.db
      .query("previewUrls")
      .withIndex("by_env_model", (q) => q.eq("environmentId", environment._id))
      .take(500),
    loadValidators(ctx, environment._id),
  ]);
  return {
    locales: {
      defaultLocale: environment.defaultLocale,
      locales: environment.locales.map(({ code, displayName, fallbacks }) => ({
        code,
        displayName,
        fallbacks,
      })),
    },
    stages: environment.stages.map(({ apiId, displayName, color, system }) => ({
      apiId,
      displayName,
      color,
      system,
    })),
    // Custom roles only: system roles can't change. Oldest first, as the Studio lists them.
    roles: roles
      .filter((role) => !role.system)
      .sort((a, b) => a._creationTime - b._creationTime)
      .map((role) => ({
        key: role.key,
        name: role.name,
        permissions: role.permissions,
        ...(role.publishStages ? { publishStages: role.publishStages } : {}),
        ...(role.contentRules?.length ? { contentRules: role.contentRules } : {}),
        ...(role.fieldAccess?.length ? { fieldAccess: role.fieldAccess } : {}),
      })),
    webhooks: await Promise.all(
      webhooks.map(async (webhook) => ({
        id: webhook._id,
        name: webhook.name,
        url: webhook.url,
        enabled: webhook.enabled,
        events: webhook.events,
        modelIds: webhook.modelIds,
        stages: webhook.stages,
        includePayload: webhook.includePayload,
        secretSha256: await hashToken(webhook.secret),
      })),
    ),
    workflows: workflows.map((workflow) => ({
      id: workflow._id,
      name: workflow.name,
      modelIds: workflow.modelIds,
      overrideRoleKeys: workflow.overrideRoleKeys,
      steps: workflow.steps,
      ...(workflow.locales ? { locales: workflow.locales } : {}),
      ...(workflow.perLocale ? { perLocale: true } : {}),
    })),
    previewUrls: previewUrls.map(({ _id, modelId, name, template }) => ({
      id: _id,
      modelId,
      name,
      template,
    })),
    // By name, as the Studio lists them.
    validators: validators
      .sort((a, b) => a.name.localeCompare(b.name))
      .map(({ validatorId, name, description, source, runOn }) => ({
        id: validatorId,
        name,
        ...(description ? { description } : {}),
        source,
        runOn,
      })),
  };
}

/** A short hash of each section, as it is now. */
export async function settingsHashes(settings: Settings): Promise<Record<SettingsSection, string>> {
  const entries = await Promise.all(
    SETTINGS_SECTIONS.map(
      async (section) =>
        [section, (await hashToken(JSON.stringify(settings[section]))).slice(0, 16)] as const,
    ),
  );
  return Object.fromEntries(entries) as Record<SettingsSection, string>;
}

const stageLookV = { apiId: v.string(), displayName: v.string(), color: v.string() };
const roleFieldsV = {
  key: v.string(),
  name: v.string(),
  permissions: v.array(v.string()),
  publishStages: v.optional(v.array(v.string())),
  contentRules: v.array(contentRuleV),
  fieldAccess: v.array(fieldAccessV),
};
const webhookFieldsV = {
  name: v.string(),
  url: v.string(),
  enabled: v.boolean(),
  events: v.array(v.string()),
  modelIds: v.array(v.string()),
  stages: v.array(v.string()),
  includePayload: v.boolean(),
  /** Sets the signing secret (from an env var in the config); absent: a new one, or kept. */
  secret: v.optional(v.string()),
};
const workflowFieldsV = {
  name: v.string(),
  modelIds: v.array(v.string()),
  overrideRoleKeys: v.array(v.string()),
  steps: v.array(workflowStepV),
  locales: v.optional(v.array(v.string())),
  perLocale: v.optional(v.boolean()),
};

const validatorFieldsV = {
  id: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  source: v.string(),
  runOn: validatorRunOnV,
};

/** One change `tessera apply` makes, run in the order sent. */
export const settingsChangeV = v.union(
  v.object({
    section: v.literal("locales"),
    action: v.literal("set"),
    defaultLocale: v.string(),
    locales: v.array(
      v.object({ code: v.string(), displayName: v.string(), fallbacks: v.array(v.string()) }),
    ),
  }),
  v.object({ section: v.literal("stages"), action: v.literal("create"), ...stageLookV }),
  v.object({ section: v.literal("stages"), action: v.literal("update"), ...stageLookV }),
  v.object({
    section: v.literal("stages"),
    action: v.literal("reorder"),
    apiIds: v.array(v.string()),
  }),
  v.object({ section: v.literal("stages"), action: v.literal("remove"), apiId: v.string() }),
  v.object({ section: v.literal("roles"), action: v.literal("create"), ...roleFieldsV }),
  v.object({ section: v.literal("roles"), action: v.literal("update"), ...roleFieldsV }),
  v.object({ section: v.literal("roles"), action: v.literal("remove"), key: v.string() }),
  v.object({ section: v.literal("webhooks"), action: v.literal("create"), ...webhookFieldsV }),
  v.object({
    section: v.literal("webhooks"),
    action: v.literal("update"),
    id: v.string(),
    ...webhookFieldsV,
  }),
  v.object({ section: v.literal("webhooks"), action: v.literal("remove"), id: v.string() }),
  v.object({ section: v.literal("workflows"), action: v.literal("create"), ...workflowFieldsV }),
  v.object({
    section: v.literal("workflows"),
    action: v.literal("update"),
    id: v.string(),
    ...workflowFieldsV,
  }),
  v.object({ section: v.literal("workflows"), action: v.literal("remove"), id: v.string() }),
  v.object({
    section: v.literal("previewUrls"),
    action: v.literal("create"),
    modelId: v.string(),
    name: v.string(),
    template: v.string(),
  }),
  v.object({
    section: v.literal("previewUrls"),
    action: v.literal("update"),
    id: v.string(),
    name: v.string(),
    template: v.string(),
  }),
  v.object({ section: v.literal("previewUrls"), action: v.literal("remove"), id: v.string() }),
  // Custom validators: a create names the new validator's id (`cvl_…`), so the schema the
  // same plan applies can refer to it.
  v.object({ section: v.literal("validators"), action: v.literal("create"), ...validatorFieldsV }),
  v.object({ section: v.literal("validators"), action: v.literal("update"), ...validatorFieldsV }),
  v.object({ section: v.literal("validators"), action: v.literal("remove"), id: v.string() }),
);
export type SettingsChange = Infer<typeof settingsChangeV>;

/** A row of `table` in this environment, by the id a change names; NOT_FOUND otherwise. */
async function rowOf<T extends "webhooks" | "workflows" | "previewUrls">(
  ctx: MutationCtx,
  table: T,
  environmentId: Id<"environments">,
  id: string,
): Promise<Doc<T>> {
  const rowId = ctx.db.normalizeId(table, id);
  const row = rowId ? await ctx.db.get(rowId) : null;
  if (!row || row.environmentId !== environmentId) fail("NOT_FOUND", `No ${table} "${id}" here`);
  return row;
}

/**
 * Applies `changes` to the token's environment, in order, all or nothing: a failing change
 * fails the whole mutation. `base` holds the hashes the plan was made from, for every section it
 * changes; a section that changed since is refused with STALE_CHANGESET. Removing a stage that
 * still has entries needs `confirm`.
 */
export async function applySettings(
  ctx: MutationCtx,
  args: {
    token: Doc<"apiTokens">;
    environment: Doc<"environments">;
    base: Record<string, string>;
    changes: SettingsChange[];
    confirm: boolean;
  },
): Promise<Record<SettingsSection, string>> {
  const { token, base, changes } = args;
  const actorId = `token:${token._id}`;
  for (const change of changes) {
    const needs = SECTION_PERMISSION[change.section];
    if (!token.permissions.includes(needs)) {
      fail("FORBIDDEN", `This token can't change ${change.section}: give it ${needs}`);
    }
    if (base[change.section] === undefined) {
      fail("VALIDATION_FAILED", `Send the hash of ${change.section} the plan was made from`);
    }
  }
  const current: Record<string, string> = await settingsHashes(
    await readSettings(ctx, args.environment),
  );
  const stale = Object.keys(base).filter((section) => current[section] !== base[section]);
  if (stale.length > 0) {
    fail("STALE_CHANGESET", `${stale.join(", ")} changed since this plan was made: plan again`, {
      sections: stale,
    });
  }
  const access: Access = {
    userId: actorId,
    permissions: PERMISSIONS.filter((permission) => token.permissions.includes(permission)),
  };
  const { projectId } = args.environment;
  const roleByKey = async (key: string) => {
    const role = await ctx.db
      .query("roles")
      .withIndex("by_project_key", (q) => q.eq("projectId", projectId).eq("key", key))
      .unique();
    if (!role) fail("NOT_FOUND", `No role "${key}"`);
    return role;
  };
  for (const change of changes) {
    // Read again before each change: the ones before it may have changed the environment.
    const environment = await ctx.db.get(args.environment._id);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    switch (change.section) {
      case "locales":
        await setLocales(ctx, environment, actorId, change);
        break;
      case "stages":
        if (change.action === "create") await createStage(ctx, environment, actorId, change);
        else if (change.action === "update") await updateStage(ctx, environment, actorId, change);
        else if (change.action === "reorder") {
          await reorderStages(ctx, environment, actorId, change.apiIds);
        } else {
          await removeStage(ctx, environment, actorId, {
            apiId: change.apiId,
            confirm: args.confirm,
          });
        }
        break;
      case "roles": {
        if (change.action === "remove") {
          await removeRole(ctx, await roleByKey(change.key), access);
          break;
        }
        const { section: _s, action, key, ...input } = change;
        if (action === "create") await createRole(ctx, projectId, access, { ...input, key });
        else await updateRole(ctx, await roleByKey(key), access, input);
        break;
      }
      case "webhooks": {
        if (change.action === "remove") {
          await removeWebhook(
            ctx,
            await rowOf(ctx, "webhooks", environment._id, change.id),
            actorId,
          );
          break;
        }
        const { name, url, enabled, events, modelIds, stages, includePayload, secret } = change;
        const settings = { name, url, enabled, events, modelIds, stages, includePayload };
        if (change.action === "create") {
          await createWebhook(ctx, environment, actorId, settings, secret);
        } else {
          const webhook = await rowOf(ctx, "webhooks", environment._id, change.id);
          await updateWebhook(ctx, webhook, actorId, settings, secret);
        }
        break;
      }
      case "workflows": {
        if (change.action === "remove") {
          const workflow = await rowOf(ctx, "workflows", environment._id, change.id);
          await removeWorkflow(ctx, workflow, actorId);
          break;
        }
        const { name, modelIds, overrideRoleKeys, steps } = change;
        const fields = { name, modelIds, overrideRoleKeys, steps };
        if (change.action === "create") await createWorkflow(ctx, environment, actorId, fields);
        else {
          const workflow = await rowOf(ctx, "workflows", environment._id, change.id);
          await updateWorkflow(ctx, workflow, actorId, fields);
        }
        break;
      }
      case "validators": {
        if (change.action === "remove") {
          await removeValidator(ctx, environment, actorId, change.id);
          break;
        }
        const { id, name, description, source, runOn } = change;
        const input = { name, description, source, runOn };
        await saveValidator(
          ctx,
          environment,
          actorId,
          change.action === "create"
            ? { ...input, newValidatorId: id }
            : { ...input, validatorId: id },
        );
        break;
      }
      case "previewUrls": {
        if (change.action === "create") {
          const { modelId, name, template } = change;
          await createPreviewUrl(ctx, environment, actorId, { modelId, name, template });
          break;
        }
        const row = await rowOf(ctx, "previewUrls", environment._id, change.id);
        if (change.action === "remove") await removePreviewUrl(ctx, row, actorId);
        else await updatePreviewUrl(ctx, row, actorId, change);
        break;
      }
    }
  }
  const environment = await ctx.db.get(args.environment._id);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return await settingsHashes(await readSettings(ctx, environment));
}
