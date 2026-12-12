import {
  type ApiData,
  broaderThan,
  CONDITION_FIELD_TYPES,
  CONTENT_ACTION_INFO,
  CONTENT_ACTIONS,
  type ContentAction,
  type ContentRestrictions,
  type ContentRule,
  type FieldAccess,
  type FieldAccessLevel,
  type FieldDef,
  isDeepEqual,
  isMissingValue,
  MAX_CONTENT_RULES,
  MAX_FIELD_ACCESS,
  MAX_RULE_CONDITIONS,
  type ModelDef,
  mergeLocalized,
  rulesAllow,
  type SchemaSnapshot,
  toApi,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { getInstanceRole } from "./access";
import { NEUTRAL_LOCALE } from "./entryStore";
import type { EntryView } from "./entryView";
import { fail } from "./errors";
import { loadSnapshot } from "./snapshot";
import { TOKEN_ACTOR } from "./webhooks";

/**
 * Content permissions (SEC-03) and field access (SEC-04); the rule model is in
 * `@tessera-cms/core` contentRules.ts and docs/PERMISSIONS.md.
 *
 * A principal (a member, or an API token) gets a ContentGuard per request: its custom role's
 * rules and field access compiled against the environment's schema, cached on the function's
 * `ctx` so a request loads its role once however many entries it reads. Writes check it in
 * lib/entryWrites.ts; reads apply `guard.view` to every entry they return.
 */

export type { ContentAction } from "@tessera-cms/core";

export type Principal =
  | { kind: "user"; userId: string }
  | { kind: "token"; tokenId: Id<"apiTokens"> };

/** The principal behind an actor id: a member's id, or `token:<id>` for an API token. */
export function principalOf(actorId: string): Principal {
  return actorId.startsWith(TOKEN_ACTOR)
    ? { kind: "token", tokenId: actorId.slice(TOKEN_ACTOR.length) as Id<"apiTokens"> }
    : { kind: "user", userId: actorId };
}

/** Matches nothing, for a token whose role is gone: it fails closed. */
const DENY_ALL: ContentRestrictions = {
  rules: [{ actions: [...CONTENT_ACTIONS], modelIds: [] }],
  fieldAccess: [],
};

/** A custom role's rules and field access; null for system roles and roles without either. */
export function roleRestrictions(
  role: Pick<Doc<"roles">, "system" | "contentRules" | "fieldAccess">,
): ContentRestrictions | null {
  if (role.system) return null;
  const rules = role.contentRules ?? [];
  const fieldAccess = role.fieldAccess ?? [];
  return rules.length > 0 || fieldAccess.length > 0 ? { rules, fieldAccess } : null;
}

/** The custom role of a member, when it restricts them; instance owners and admins have none. */
async function memberRole(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  userId: string,
): Promise<Doc<"roles"> | null> {
  const instanceRole = await getInstanceRole(ctx, userId);
  if (instanceRole === "owner" || instanceRole === "admin") return null;
  const member = await ctx.db
    .query("projectMembers")
    .withIndex("by_project_user", (q) => q.eq("projectId", projectId).eq("userId", userId))
    .unique();
  return member ? await ctx.db.get(member.roleId) : null;
}

/** What limits `principal` in `projectId`; null when nothing does. */
export async function restrictionsOf(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  principal: Principal,
): Promise<ContentRestrictions | null> {
  if (principal.kind === "user") {
    const role = await memberRole(ctx, projectId, principal.userId);
    return role ? roleRestrictions(role) : null;
  }
  const token = await ctx.db.get(principal.tokenId);
  if (!token?.roleId) return null;
  const role = await ctx.db.get(token.roleId);
  return role && role.projectId === projectId ? roleRestrictions(role) : DENY_ALL;
}

/** The role a restricted member's preview tokens follow; undefined when they aren't restricted. */
export async function restrictingRoleId(
  ctx: QueryCtx | MutationCtx,
  projectId: Id<"projects">,
  userId: string,
): Promise<Id<"roles"> | undefined> {
  const role = await memberRole(ctx, projectId, userId);
  return role && roleRestrictions(role) ? role._id : undefined;
}

/** One action as a guard checks it: the entry's model, and its locale, stage and data. */
export interface GuardTarget {
  modelId: string;
  locale?: string | undefined;
  stage?: string | undefined;
  /** The entry's data in the locale, by apiId; absent when unknown (conditions then fail). */
  data?: ApiData | undefined;
}

export interface ContentGuard {
  /** Whether rules or field access limit the principal at all. */
  readonly restricted: boolean;
  /** Whether rules name the read action, so some entries may be unreadable. */
  readonly limitsRead: boolean;
  /** The environment's schema; loaded only for restricted principals. */
  readonly snapshot: SchemaSnapshot | null;
  allows(action: ContentAction, target: GuardTarget): boolean;
  /** The model's fields the principal is limited on, by apiId. */
  fields(modelId: string): Readonly<Record<string, FieldAccessLevel>>;
  /** `data` (by apiId) without the model's hidden fields. */
  strip(modelId: string, data: ApiData): ApiData;
  /** The entry as the principal may read it: null when they can't, hidden fields left out. */
  view(view: EntryView): EntryView | null;
}

const OPEN_GUARD: ContentGuard = {
  restricted: false,
  limitsRead: false,
  snapshot: null,
  allows: () => true,
  fields: () => ({}),
  strip: (_modelId, data) => data,
  view: (view) => view,
};

function compileGuard(
  restrictions: ContentRestrictions,
  environment: Doc<"environments">,
  snapshot: SchemaSnapshot,
): ContentGuard {
  const models = new Map(snapshot.models.map((model) => [model.id, model]));
  const byApiId = new Map(snapshot.models.map((model) => [model.apiId, model]));
  const levels = new Map<string, Record<string, FieldAccessLevel>>();
  const fields = (modelId: string) => {
    let result = levels.get(modelId);
    if (!result) {
      result = {};
      const model = models.get(modelId);
      for (const entry of restrictions.fieldAccess) {
        if (entry.modelId !== modelId) continue;
        const field = model?.fields.find((candidate) => candidate.id === entry.fieldId);
        if (field) result[field.apiId] = entry.access;
      }
      levels.set(modelId, result);
    }
    return result;
  };
  const allows = (action: ContentAction, target: GuardTarget) => {
    const model = models.get(target.modelId);
    const { data } = target;
    return rulesAllow(restrictions.rules, {
      action,
      modelId: target.modelId,
      environment: environment.apiId,
      locale: target.locale,
      stage: target.stage,
      value:
        data && model
          ? (fieldId) => {
              const field = model.fields.find((candidate) => candidate.id === fieldId);
              return field ? data[field.apiId] : undefined;
            }
          : undefined,
    });
  };
  const strip = (modelId: string, data: ApiData) => {
    const limited = fields(modelId);
    if (!Object.values(limited).includes("hidden")) return data;
    return Object.fromEntries(Object.entries(data).filter(([key]) => limited[key] !== "hidden"));
  };
  return {
    restricted: true,
    limitsRead: restrictions.rules.some((rule) => rule.actions.includes("read")),
    snapshot,
    allows,
    fields,
    strip,
    view: (view) => {
      const model = byApiId.get(view.modelApiId);
      if (!model) return null;
      const target = { modelId: model.id, locale: view.locale, stage: view.stage, data: view.data };
      if (!allows("read", target)) return null;
      // `changed` compares every field of the draft: it says nothing to a principal who can't
      // read the draft, or who has fields hidden (they could change unseen).
      const changed =
        view.changed &&
        allows("read", { ...target, stage: "DRAFT" }) &&
        !Object.values(fields(model.id)).includes("hidden");
      return { ...view, changed, data: strip(model.id, view.data) };
    },
  };
}

/** Guards compiled during the current function call, by environment and principal. */
const guards = new WeakMap<object, Map<string, Promise<ContentGuard>>>();

/** The principal's guard in `environment`, compiled once per function call. */
export function contentGuard(
  ctx: QueryCtx | MutationCtx,
  args: {
    environment: Doc<"environments">;
    principal: Principal;
    /** The environment's schema, when the caller has it already. */
    snapshot?: SchemaSnapshot | undefined;
  },
): Promise<ContentGuard> {
  const { environment, principal } = args;
  let cache = guards.get(ctx);
  if (!cache) {
    cache = new Map();
    guards.set(ctx, cache);
  }
  const key = `${environment._id}|${principal.kind === "user" ? principal.userId : `${TOKEN_ACTOR}${principal.tokenId}`}`;
  let guard = cache.get(key);
  if (!guard) {
    guard = (async () => {
      const restrictions = await restrictionsOf(ctx, environment.projectId, principal);
      if (!restrictions) return OPEN_GUARD;
      const snapshot = args.snapshot ?? (await loadSnapshot(ctx, environment._id));
      return compileGuard(restrictions, environment, snapshot);
    })();
    cache.set(key, guard);
  }
  return guard;
}

/** The guard of the member or token behind `actorId` (lib/entryWrites.ts actor ids). */
export const actorGuard = (
  ctx: QueryCtx | MutationCtx,
  environment: Doc<"environments">,
  actorId: string,
  snapshot?: SchemaSnapshot,
) => contentGuard(ctx, { environment, principal: principalOf(actorId), snapshot });

/**
 * The guard of a custom role itself, for server-side readers that follow one (the search
 * sync, lib/searchSync.ts). A role that's gone or from another project fails closed.
 */
export async function roleGuard(
  ctx: QueryCtx | MutationCtx,
  environment: Doc<"environments">,
  roleId: Id<"roles">,
  snapshot: SchemaSnapshot,
): Promise<ContentGuard> {
  const role = await ctx.db.get(roleId);
  if (!role || role.projectId !== environment.projectId) {
    return compileGuard(DENY_ALL, environment, snapshot);
  }
  const restrictions = roleRestrictions(role);
  return restrictions ? compileGuard(restrictions, environment, snapshot) : OPEN_GUARD;
}

/** Fails for an action the rules don't allow: NOT_FOUND for reads, FORBIDDEN otherwise. */
function deny(
  action: ContentAction,
  model: ModelDef | undefined,
  target: { locale?: string | undefined; stage?: string | undefined },
): never {
  if (action === "read") fail("NOT_FOUND", "Entry not found");
  const what = model ? `this ${model.displayName} entry` : "this entry";
  const where = [
    target.locale ? `in ${target.locale}` : "",
    target.stage ? `in the ${target.stage} stage` : "",
  ]
    .filter(Boolean)
    .join(" ");
  fail(
    "FORBIDDEN",
    `Your role can't ${CONTENT_ACTION_INFO[action].label.toLowerCase()} ${what}${where ? ` ${where}` : ""}`,
    {
      action,
      ...(model ? { model: model.apiId } : {}),
      ...(target.locale ? { locale: target.locale } : {}),
      ...(target.stage ? { stage: target.stage } : {}),
    },
  );
}

/** Throws FORBIDDEN (or NOT_FOUND for read) when the principal may not do `action` on this content. */
export async function assertContentAccess(
  ctx: QueryCtx | MutationCtx,
  args: {
    projectId: Id<"projects">;
    environmentId: Id<"environments">;
    principal: { kind: "user"; userId: string } | { kind: "token"; tokenId: Id<"apiTokens"> };
    action: ContentAction;
    modelId: string;
    locale?: string;
    stage?: string;
    /** The entry's data keyed by apiId, for `where` conditions; omit when not known yet. */
    data?: Record<string, unknown>;
  },
): Promise<void> {
  const environment = await ctx.db.get(args.environmentId);
  if (!environment || environment.projectId !== args.projectId) {
    fail("NOT_FOUND", "Environment not found");
  }
  const guard = await contentGuard(ctx, { environment, principal: args.principal });
  if (!guard.allows(args.action, args)) {
    deny(
      args.action,
      guard.snapshot?.models.find((model) => model.id === args.modelId),
      args,
    );
  }
}

/**
 * A draft edit's checks (lib/entryWrites.ts): the rules for `action` on the entry as it is in
 * `locale` (`before`, when that locale exists) and as the edit leaves it (`after`), and field
 * access for every field `input` changes. `current` is what the fields hold now (null when
 * creating: fields then start from their initial values, and sending one empty, as forms do for
 * untouched fields, doesn't count as changing it).
 */
export async function assertCanEdit(
  ctx: MutationCtx,
  args: {
    environment: Doc<"environments">;
    userId: string;
    snapshot: SchemaSnapshot;
    model: ModelDef;
    action: "create" | "update";
    locale: string;
    current: ApiData | null;
    before?: ApiData | undefined;
    after: ApiData;
    input: Record<string, unknown>;
  },
): Promise<void> {
  const { model, locale } = args;
  const guard = await actorGuard(ctx, args.environment, args.userId, args.snapshot);
  if (!guard.restricted) return;
  for (const data of args.before ? [args.before, args.after] : [args.after]) {
    if (!guard.allows(args.action, { modelId: model.id, locale, data })) {
      deny(args.action, model, { locale });
    }
  }
  const limited = guard.fields(model.id);
  for (const [apiId, value] of Object.entries(args.input)) {
    const level = limited[apiId];
    if (!level) continue;
    const field = model.fields.find((candidate) => candidate.apiId === apiId);
    const was = args.current ? args.current[apiId] : field?.initialValue;
    const empty = isMissingValue(value) && (!args.current || isMissingValue(was));
    if (empty || isDeepEqual(value, was)) continue;
    fail(
      "FORBIDDEN",
      `Your role can't change ${field?.displayName ?? apiId}: it's ${level === "hidden" ? "hidden" : "read-only"} for you`,
      { field: apiId, access: level },
    );
  }
}

/**
 * Publishing, unpublishing or deleting (lib/entryWrites.ts): the rules must allow `action` in
 * every locale it touches, each judged on that locale's content. Publish reads the DRAFT,
 * unpublish the stage it removes from, delete every DRAFT locale.
 */
export async function assertCanActOnEntry(
  ctx: MutationCtx,
  args: {
    entry: Doc<"entries">;
    environment: Doc<"environments">;
    userId: string;
    action: "publish" | "unpublish" | "delete";
    stage?: string | undefined;
    locales?: string[] | undefined;
  },
): Promise<void> {
  const { entry, action, stage } = args;
  const guard = await actorGuard(ctx, args.environment, args.userId);
  if (!guard.restricted || !guard.snapshot) return;
  const { snapshot } = guard;
  const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
  if (!model) return;
  const docStage = action === "unpublish" && stage ? stage : "DRAFT";
  for (const { locale, data } of await localeData(ctx, {
    entry,
    model,
    snapshot,
    stage: docStage,
  })) {
    if (args.locales && !args.locales.includes(locale)) continue;
    if (!guard.allows(action, { modelId: model.id, locale, stage, data })) {
      deny(action, model, { locale, stage });
    }
  }
}

/**
 * `data` without the fields `userId` may not write (hidden or read-only for them), for copies
 * (duplicate, Copy to, templates): those fields start at their initial values instead.
 */
export async function writableData(
  ctx: MutationCtx,
  args: { environment: Doc<"environments">; userId: string; model: ModelDef; data: ApiData },
): Promise<ApiData> {
  const guard = await actorGuard(ctx, args.environment, args.userId);
  const limited = guard.fields(args.model.id);
  if (Object.keys(limited).length === 0) return args.data;
  return Object.fromEntries(Object.entries(args.data).filter(([apiId]) => !limited[apiId]));
}

/** The entry's content in `stage`, per locale: neutral fields plus the locale's own, by apiId. */
export async function localeData(
  ctx: QueryCtx | MutationCtx,
  args: {
    entry: Pick<Doc<"entries">, "_id">;
    model: ModelDef;
    snapshot: SchemaSnapshot;
    stage: string;
  },
): Promise<{ locale: string; data: ApiData }[]> {
  const docs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) =>
      q.eq("entryId", args.entry._id).eq("stage", args.stage),
    )
    .collect();
  const neutral = docs.find((doc) => doc.locale === NEUTRAL_LOCALE)?.data ?? {};
  return docs
    .filter((doc) => doc.locale !== NEUTRAL_LOCALE)
    .map((doc) => ({
      locale: doc.locale,
      data: toApi(
        args.model,
        args.snapshot,
        mergeLocalized(args.model, args.snapshot, neutral, [doc]),
      ),
    }));
}

/**
 * The locales of the entry's `stage` content in which the guard allows `action`; every locale
 * for an unrestricted principal (null).
 */
export async function allowedLocales(
  ctx: QueryCtx | MutationCtx,
  guard: ContentGuard,
  args: { entry: Pick<Doc<"entries">, "_id" | "modelId">; action: ContentAction; stage: string },
): Promise<string[] | null> {
  if (!guard.restricted || !guard.snapshot) return null;
  const { snapshot } = guard;
  const model = snapshot.models.find((candidate) => candidate.id === args.entry.modelId);
  if (!model) return [];
  const staged = await localeData(ctx, { entry: args.entry, model, snapshot, stage: args.stage });
  return staged
    .filter(({ locale, data }) =>
      guard.allows(args.action, { modelId: model.id, locale, stage: args.stage, data }),
    )
    .map(({ locale }) => locale);
}

/**
 * Fails unless the guard allows `action` on the entry in at least one locale of its DRAFT: for
 * actions on the whole entry, like commenting on it or listing its history.
 */
export async function assertEntryAccess(
  ctx: QueryCtx | MutationCtx,
  guard: ContentGuard,
  args: { entry: Doc<"entries">; action: ContentAction; field?: string | undefined },
): Promise<void> {
  const locales = await allowedLocales(ctx, guard, { ...args, stage: "DRAFT" });
  const model = guard.snapshot?.models.find((candidate) => candidate.id === args.entry.modelId);
  if (locales && locales.length === 0) deny(args.action, model, {});
  if (args.field && model && guard.fields(model.id)[args.field] === "hidden") {
    fail("NOT_FOUND", `No field "${args.field}"`);
  }
}

// ---------------------------------------------------------------------------------------------
// Roles: checking the rules a role is given, and that nobody gives more than they have.

/** Every model, locale, stage and environment of a project, for checking rules against. */
async function projectCatalog(ctx: QueryCtx, projectId: Id<"projects">) {
  const environments = await ctx.db
    .query("environments")
    .withIndex("by_project_apiId", (q) => q.eq("projectId", projectId))
    .take(100);
  environments.sort((a, b) => Number(b.isPrimary) - Number(a.isPrimary));
  const models = new Map<string, ModelDef>();
  const enumerations = new Map<string, SchemaSnapshot["enumerations"][number]>();
  for (const environment of environments) {
    const snapshot = await loadSnapshot(ctx, environment._id);
    for (const model of snapshot.models) if (!models.has(model.id)) models.set(model.id, model);
    for (const e of snapshot.enumerations) if (!enumerations.has(e.id)) enumerations.set(e.id, e);
  }
  return {
    models,
    enumerations,
    environments: environments.map((environment) => environment.apiId),
    locales: [...new Set(environments.flatMap((e) => e.locales.map((locale) => locale.code)))],
    stages: [...new Set(environments.flatMap((e) => e.stages.map((stage) => stage.apiId)))],
  };
}

const CONDITION_TYPES: Partial<Record<string, true>> = Object.fromEntries(
  CONDITION_FIELD_TYPES.map((type) => [type, true]),
);

/** Why `value` can't be compared with `field`'s values, or null when it can. */
function conditionValueProblem(
  field: FieldDef,
  value: unknown,
  enumerations: Map<string, SchemaSnapshot["enumerations"][number]>,
): string | null {
  switch (field.type) {
    case "int":
    case "float":
      return typeof value === "number" ? null : "a number";
    case "boolean":
      return typeof value === "boolean" ? null : "true or false";
    case "enum": {
      const values = enumerations.get(field.config?.enumerationId ?? "")?.values ?? [];
      return values.some((candidate) => candidate.apiId === value) ? null : "one of its values";
    }
    default:
      return typeof value === "string" && value.length > 0 ? null : "a text value";
  }
}

function invalid(message: string, field: string): never {
  fail("VALIDATION_FAILED", message, { field });
}

/**
 * A role's content rules and field access, checked against the project's schema (every
 * environment's models) and normalized: absent when empty.
 */
export async function checkRoleAccess(
  ctx: QueryCtx,
  projectId: Id<"projects">,
  input: { contentRules?: ContentRule[] | undefined; fieldAccess?: FieldAccess[] | undefined },
): Promise<{ contentRules?: ContentRule[]; fieldAccess?: FieldAccess[] }> {
  const rules = input.contentRules ?? [];
  const access = input.fieldAccess ?? [];
  if (rules.length === 0 && access.length === 0) return {};
  if (rules.length > MAX_CONTENT_RULES) {
    invalid(`A role can have up to ${MAX_CONTENT_RULES} content rules`, "contentRules");
  }
  if (access.length > MAX_FIELD_ACCESS) {
    invalid(`A role can limit up to ${MAX_FIELD_ACCESS} fields`, "fieldAccess");
  }
  const catalog = await projectCatalog(ctx, projectId);
  const contentRules = rules.map((rule, index): ContentRule => {
    const at = `Rule ${index + 1}`;
    if (rule.actions.length === 0) invalid(`${at}: choose at least one action`, "contentRules");
    const lists = {
      models: [rule.modelIds, [...catalog.models.keys()]],
      locales: [rule.locales, catalog.locales],
      stages: [rule.stages, catalog.stages],
      environments: [rule.environments, catalog.environments],
    } as const;
    for (const [name, [chosen, known]] of Object.entries(lists)) {
      if (!chosen) continue;
      if (chosen.length === 0) invalid(`${at}: choose at least one of the ${name}`, "contentRules");
      const unknown = chosen.filter((item) => !known.includes(item));
      if (unknown.length > 0) {
        invalid(`${at}: unknown ${name}: ${unknown.join(", ")}`, "contentRules");
      }
    }
    for (const modelId of rule.modelIds ?? []) {
      if (catalog.models.get(modelId)?.kind === "component") {
        invalid(`${at}: components have no entries of their own`, "contentRules");
      }
    }
    const where = rule.where ?? [];
    if (where.length > MAX_RULE_CONDITIONS) {
      invalid(`${at}: up to ${MAX_RULE_CONDITIONS} conditions`, "contentRules");
    }
    if (where.length > 0 && rule.modelIds?.length !== 1) {
      invalid(`${at}: a rule with conditions applies to exactly one model`, "contentRules");
    }
    const model = catalog.models.get(rule.modelIds?.[0] ?? "");
    for (const condition of where) {
      const field = model?.fields.find((candidate) => candidate.id === condition.fieldId);
      if (!model || !field) invalid(`${at}: a condition's field doesn't exist`, "contentRules");
      if (!CONDITION_TYPES[field.type]) {
        invalid(
          `${at}: conditions can't test ${field.type} fields like ${field.apiId}`,
          "contentRules",
        );
      }
      const values: unknown[] =
        condition.op === "in"
          ? Array.isArray(condition.value) && condition.value.length > 0
            ? condition.value
            : invalid(`${at}: "in" takes a list of values for ${field.apiId}`, "contentRules")
          : [condition.value];
      for (const value of values) {
        const problem = conditionValueProblem(field, value, catalog.enumerations);
        if (problem)
          invalid(`${at}: ${field.apiId} must be compared with ${problem}`, "contentRules");
      }
    }
    return {
      actions: [...new Set(rule.actions)],
      ...(rule.modelIds ? { modelIds: [...new Set(rule.modelIds)] } : {}),
      ...(rule.locales ? { locales: [...new Set(rule.locales)] } : {}),
      ...(rule.stages ? { stages: [...new Set(rule.stages)] } : {}),
      ...(rule.environments ? { environments: [...new Set(rule.environments)] } : {}),
      ...(where.length > 0 ? { where } : {}),
    };
  });
  const seen = new Set<string>();
  const fieldAccess = access.map((entry) => {
    const model = catalog.models.get(entry.modelId);
    const field = model?.fields.find((candidate) => candidate.id === entry.fieldId);
    if (!model || !field) invalid("Field access names a field that doesn't exist", "fieldAccess");
    const key = `${entry.modelId}|${entry.fieldId}`;
    if (seen.has(key)) invalid(`${model.apiId}.${field.apiId} is listed twice`, "fieldAccess");
    seen.add(key);
    return { modelId: entry.modelId, fieldId: entry.fieldId, access: entry.access };
  });
  return {
    ...(contentRules.length > 0 ? { contentRules } : {}),
    ...(fieldAccess.length > 0 ? { fieldAccess } : {}),
  };
}

/**
 * Fails when holders of a role (or a token) with `permissions` and these rules and field access
 * could do more than `userId` (a member, or `token:<id>` for an API token) can: nobody hands
 * out access they don't have themselves.
 */
export async function assertNotBroader(
  ctx: QueryCtx,
  args: {
    projectId: Id<"projects">;
    userId: string;
    permissions: readonly string[];
    restrictions: ContentRestrictions | null;
    what: string;
  },
): Promise<void> {
  const own = await restrictionsOf(ctx, args.projectId, principalOf(args.userId));
  const problems = broaderThan(args.restrictions, own, args.permissions);
  if (problems.length > 0) {
    fail(
      "FORBIDDEN",
      `You can't ${args.what}: it would allow more than your role does (${problems.join("; ")})`,
    );
  }
}
