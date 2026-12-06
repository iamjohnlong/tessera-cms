import {
  type ApiData,
  type EntryIssue,
  isMissingValue,
  type ModelDef,
  mimeAllowed,
  referencedEntryIds,
  type SchemaSnapshot,
  slugify,
  splitByLocalization,
  toApi,
  toStored,
  validateEntryData,
} from "@tessera/core";
import { paginationOptsValidator } from "convex/server";
import { ConvexError, v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import { type MutationCtx, mutation, type QueryCtx, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import {
  assertUnique,
  deleteDocument,
  deleteEntryEverywhere,
  getDocument,
  NEUTRAL_LOCALE,
  writeDocument,
} from "./lib/entryStore";
import { describeEntry, type EntryView, localeChain } from "./lib/entryView";
import { fail, failValidation } from "./lib/errors";
import { getModelByApiId, loadSnapshot } from "./lib/snapshot";
import { emitWebhookEvent } from "./lib/webhooks";

const DRAFT = "DRAFT";
const PUBLISHED = "PUBLISHED";
const MAX_PAGE_SIZE = 100;

async function loadEnvironment(ctx: QueryCtx | MutationCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

async function loadEntry(ctx: QueryCtx | MutationCtx, entryId: Id<"entries">) {
  const entry = await ctx.db.get(entryId);
  if (!entry) fail("NOT_FOUND", "Entry not found");
  const environment = await loadEnvironment(ctx, entry.environmentId);
  return { entry, environment };
}

function modelById(snapshot: SchemaSnapshot, modelId: string): ModelDef {
  const model = snapshot.models.find((candidate) => candidate.id === modelId);
  if (!model) fail("NOT_FOUND", "The entry's model no longer exists");
  return model;
}

function assertLocale(environment: Doc<"environments">, locale: string): void {
  if (!environment.locales.some((candidate) => candidate.code === locale)) {
    fail("VALIDATION_FAILED", `Locale "${locale}" is not configured`);
  }
}

/** Fills empty slugs from their source field. */
function fillSlugs(model: ModelDef, data: ApiData): void {
  for (const field of model.fields) {
    const sourceId = field.config?.slugSourceFieldId;
    if (field.type !== "slug" || !sourceId || !isMissingValue(data[field.apiId])) continue;
    const source = model.fields.find((candidate) => candidate.id === sourceId);
    const sourceValue = source ? data[source.apiId] : undefined;
    if (typeof sourceValue !== "string") continue;
    const slug = slugify(sourceValue);
    if (slug) data[field.apiId] = slug;
  }
}

/**
 * Every reference, and every entry a rich text field embeds, must be an existing entry of an
 * allowed model in the same environment; every asset must be in the environment's library and
 * have a file type the field allows.
 */
async function checkReferences(
  ctx: MutationCtx,
  model: ModelDef,
  environmentId: Id<"environments">,
  data: ApiData,
): Promise<EntryIssue[]> {
  const errors: EntryIssue[] = [];
  for (const field of model.fields) {
    const value = data[field.apiId];
    if (value == null) continue;
    if (field.type === "asset") {
      const items = field.list && Array.isArray(value) ? value : [value];
      for (const [index, item] of items.entries()) {
        const assetId = typeof item === "string" ? ctx.db.normalizeId("assets", item) : null;
        const asset = assetId ? await ctx.db.get(assetId) : null;
        const path = field.list ? `${field.apiId}[${index}]` : field.apiId;
        if (!asset || asset.environmentId !== environmentId) {
          errors.push({
            path,
            code: "type",
            message: `${field.displayName} must be an asset of this environment`,
          });
        } else if (!mimeAllowed(field.config?.allowedMimeTypes, asset.mimeType)) {
          errors.push({
            path,
            code: "type",
            message: `${field.displayName} doesn't take ${asset.mimeType} files`,
          });
        }
      }
      continue;
    }
    const ids = referencedEntryIds(field, value);
    const allowed = field.config?.allowedModelIds ?? [];
    for (const [index, id] of ids.entries()) {
      const entryId = ctx.db.normalizeId("entries", id);
      const target = entryId ? await ctx.db.get(entryId) : null;
      if (!target || target.environmentId !== environmentId || !allowed.includes(target.modelId)) {
        errors.push({
          path: field.list && field.type === "reference" ? `${field.apiId}[${index}]` : field.apiId,
          code: "type",
          message:
            field.type === "reference"
              ? `${field.displayName} must reference an existing entry of an allowed model`
              : `${field.displayName} embeds an entry that doesn't exist or isn't allowed`,
        });
      }
    }
  }
  return errors;
}

/**
 * Tells the environment's webhooks about a change to an entry. `stage` is null for deletes;
 * the entry's data is read (in the stage) only if a webhook wants it.
 */
async function emitEntryEvent(
  ctx: MutationCtx,
  args: {
    event: "entry.create" | "entry.update" | "entry.publish" | "entry.unpublish" | "entry.delete";
    environment: Doc<"environments">;
    snapshot: SchemaSnapshot;
    entry: Doc<"entries">;
    model: ModelDef;
    stage: string | null;
    locales?: string[];
    actorId: string;
  },
) {
  const { environment, snapshot, entry, stage } = args;
  // The default locale's view, unless the event concerns only other locales.
  const locale =
    !args.locales || args.locales.includes(environment.defaultLocale)
      ? environment.defaultLocale
      : (args.locales[0] ?? environment.defaultLocale);
  await emitWebhookEvent(ctx, {
    environment,
    event: args.event,
    actorId: args.actorId,
    entry: {
      id: entry._id,
      modelId: args.model.id,
      modelApiId: args.model.apiId,
      stage,
      ...(args.locales ? { locales: args.locales } : {}),
    },
    ...(stage && args.event !== "entry.unpublish"
      ? {
          loadData: async () =>
            (
              await describeEntry(ctx, {
                entry,
                snapshot,
                stage,
                chain: localeChain(environment, locale),
              })
            )?.data,
        }
      : {}),
  });
}

export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    modelApiId: v.string(),
    locale: v.optional(v.string()),
    data: v.record(v.string(), v.any()),
  },
  returns: v.id("entries"),
  handler: async (ctx, args) => {
    const environment = await loadEnvironment(ctx, args.environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:create");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = getModelByApiId(snapshot, args.modelApiId);
    if (model.kind === "component") {
      fail("VALIDATION_FAILED", `"${model.apiId}" is a component; it has no entries of its own`);
    }
    if (model.kind === "singleton") {
      const existing = await ctx.db
        .query("entries")
        .withIndex("by_env_model", (q) =>
          q.eq("environmentId", environment._id).eq("modelId", model.id),
        )
        .first();
      if (existing)
        fail("SINGLETON_EXISTS", `"${model.apiId}" already has its entry`, {
          entryId: existing._id,
        });
    }
    const locale = args.locale ?? environment.defaultLocale;
    assertLocale(environment, locale);

    const apiData: ApiData = {};
    for (const field of model.fields) {
      if (field.initialValue !== undefined) apiData[field.apiId] = field.initialValue;
    }
    Object.assign(apiData, args.data);
    fillSlugs(model, apiData);
    const result = validateEntryData(model, snapshot, apiData, { mode: "draft" });
    if (!result.ok) failValidation(result.errors);
    const referenceErrors = await checkReferences(ctx, model, environment._id, apiData);
    if (referenceErrors.length > 0) failValidation(referenceErrors);

    const now = Date.now();
    const entryId = await ctx.db.insert("entries", {
      projectId: environment.projectId,
      environmentId: environment._id,
      modelId: model.id,
      createdBy: userId,
      updatedBy: userId,
      updatedAt: now,
      revision: 0,
    });
    const entry = (await ctx.db.get(entryId)) as Doc<"entries">;
    const { neutral, localized } = splitByLocalization(model, toStored(model, snapshot, apiData));
    const write = { entry, stage: DRAFT, model, userId, now };
    await writeDocument(ctx, { ...write, locale: NEUTRAL_LOCALE, data: neutral });
    await writeDocument(ctx, { ...write, locale, data: localized });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "entry.create",
      targetType: "entry",
      targetId: entryId,
      details: { model: model.apiId, locale },
    });
    await emitEntryEvent(ctx, {
      event: "entry.create",
      environment,
      snapshot,
      entry,
      model,
      stage: DRAFT,
      locales: [locale],
      actorId: userId,
    });
    return entryId;
  },
});

/** Merges `data` into the DRAFT: neutral fields into "*", localized fields into `locale`. */
export const update = mutation({
  args: { entryId: v.id("entries"), locale: v.string(), data: v.record(v.string(), v.any()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { entry, environment } = await loadEntry(ctx, args.entryId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:update");
    await updateDraft(ctx, { entry, environment, userId, locale: args.locale, data: args.data });
    return null;
  },
});

interface EntryAction {
  entry: Doc<"entries">;
  environment: Doc<"environments">;
  userId: string;
}

/** Merges `data` into the entry's DRAFT in `locale`; fails before writing when it's invalid. */
async function updateDraft(
  ctx: MutationCtx,
  args: EntryAction & { locale: string; data: Record<string, unknown> },
): Promise<void> {
  const { entry, environment, userId } = args;
  assertLocale(environment, args.locale);
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = modelById(snapshot, entry.modelId);

  const neutralDoc = await getDocument(ctx, entry._id, DRAFT, NEUTRAL_LOCALE);
  const localeDoc = await getDocument(ctx, entry._id, DRAFT, args.locale);
  const current = toApi(model, snapshot, { ...neutralDoc?.data, ...localeDoc?.data });
  const apiData: ApiData = { ...current, ...args.data };
  fillSlugs(model, apiData);
  const result = validateEntryData(model, snapshot, apiData, { mode: "draft" });
  if (!result.ok) failValidation(result.errors);
  const referenceErrors = await checkReferences(ctx, model, environment._id, args.data);
  if (referenceErrors.length > 0) failValidation(referenceErrors);

  const now = Date.now();
  const { neutral, localized } = splitByLocalization(model, toStored(model, snapshot, apiData));
  const write = { entry, stage: DRAFT, model, userId, now };
  await writeDocument(ctx, { ...write, locale: NEUTRAL_LOCALE, data: neutral });
  await writeDocument(ctx, { ...write, locale: args.locale, data: localized });
  await ctx.db.patch(entry._id, { updatedAt: now, updatedBy: userId });
  await emitEntryEvent(ctx, {
    event: "entry.update",
    environment,
    snapshot,
    entry,
    model,
    stage: DRAFT,
    locales: [args.locale],
    actorId: userId,
  });
}

export const get = query({
  args: { entryId: v.id("entries"), stage: v.string(), locale: v.string() },
  handler: async (ctx, args): Promise<EntryView | null> => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) return null;
    const environment = await loadEnvironment(ctx, entry.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const snapshot = await loadSnapshot(ctx, environment._id);
    return await describeEntry(ctx, {
      entry,
      snapshot,
      stage: args.stage,
      chain: localeChain(environment, args.locale),
    });
  },
});

const whereV = v.object({
  field: v.string(),
  op: v.union(
    v.literal("eq"),
    v.literal("gt"),
    v.literal("gte"),
    v.literal("lt"),
    v.literal("lte"),
  ),
  value: v.union(v.string(), v.number(), v.boolean(), v.null()),
});

/**
 * Lists entries of a model in a stage. Without `where`, ordered by `updatedAt`; with `where`,
 * served by `fieldIndex` in value order (the field must be filterable).
 */
export const list = query({
  args: {
    environmentId: v.id("environments"),
    modelApiId: v.string(),
    stage: v.string(),
    locale: v.string(),
    paginationOpts: paginationOptsValidator,
    order: v.optional(v.union(v.literal("updatedAt_DESC"), v.literal("updatedAt_ASC"))),
    where: v.optional(whereV),
  },
  handler: async (ctx, args) => {
    const environment = await loadEnvironment(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = getModelByApiId(snapshot, args.modelApiId);
    const paginationOpts = {
      ...args.paginationOpts,
      numItems: Math.min(args.paginationOpts.numItems, MAX_PAGE_SIZE),
    };
    const describe = async (entryId: Id<"entries">) => {
      const entry = await ctx.db.get(entryId);
      if (!entry) return null;
      return await describeEntry(ctx, {
        entry,
        snapshot,
        stage: args.stage,
        chain: localeChain(environment, args.locale),
      });
    };

    if (!args.where) {
      const result = await ctx.db
        .query("entryDocuments")
        .withIndex("by_list", (q) =>
          q
            .eq("environmentId", environment._id)
            .eq("modelId", model.id)
            .eq("stage", args.stage)
            .eq("locale", NEUTRAL_LOCALE),
        )
        .order(args.order === "updatedAt_ASC" ? "asc" : "desc")
        .paginate(paginationOpts);
      const page = await Promise.all(result.page.map((doc) => describe(doc.entryId)));
      return { ...result, page: page.filter((item) => item !== null) };
    }

    const { where } = args;
    const field = model.fields.find((candidate) => candidate.apiId === where.field);
    if (!field?.filterable) {
      fail("VALIDATION_FAILED", `"${where.field}" is not a filterable field of "${model.apiId}"`, {
        errors: [
          {
            path: where.field,
            code: "type",
            message: "Mark the field as filterable to filter on it",
          },
        ],
      });
    }
    // Enum filters take the value apiId; the index holds the stable value id.
    let value = where.value;
    if (field.type === "enum" && typeof value === "string") {
      const enumeration = snapshot.enumerations.find((e) => e.id === field.config?.enumerationId);
      value = enumeration?.values.find((candidate) => candidate.apiId === value)?.id ?? value;
    }
    const locale = field.localized ? args.locale : NEUTRAL_LOCALE;
    const result = await ctx.db
      .query("fieldIndex")
      .withIndex("by_value", (q) => {
        const prefix = q
          .eq("environmentId", environment._id)
          .eq("modelId", model.id)
          .eq("stage", args.stage)
          .eq("locale", locale)
          .eq("fieldId", field.id);
        // Index ranges span types (null < number < boolean < string), so a range on a number
        // is bounded below by null and above by `false`, and a range on a string from "".
        switch (where.op) {
          case "eq":
            return prefix.eq("value", value);
          case "gt":
            return typeof value === "number"
              ? prefix.gt("value", value).lt("value", false)
              : prefix.gt("value", value);
          case "gte":
            return typeof value === "number"
              ? prefix.gte("value", value).lt("value", false)
              : prefix.gte("value", value);
          case "lt":
            return typeof value === "number"
              ? prefix.gt("value", null).lt("value", value)
              : prefix.gte("value", "").lt("value", value);
          case "lte":
            return typeof value === "number"
              ? prefix.gt("value", null).lte("value", value)
              : prefix.gte("value", "").lte("value", value);
        }
      })
      .paginate(paginationOpts);
    const page = await Promise.all(result.page.map((row) => describe(row.entryId)));
    return { ...result, page: page.filter((item) => item !== null) };
  },
});

/**
 * Copies the DRAFT into `toStage` for the given locales (default: all draft locales) after
 * publish-mode validation and per-stage uniqueness checks, and records a version per document.
 */
export const publish = mutation({
  args: {
    entryId: v.id("entries"),
    locales: v.optional(v.array(v.string())),
    toStage: v.optional(v.string()),
  },
  returns: v.object({ revision: v.number() }),
  handler: async (ctx, args) => {
    const { entry, environment } = await loadEntry(ctx, args.entryId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:publish");
    const revision = await publishEntry(ctx, {
      entry,
      environment,
      userId,
      locales: args.locales,
      toStage: args.toStage,
    });
    return { revision };
  },
});

/**
 * Copies the DRAFT (all its locales, or `locales`) to `toStage` (PUBLISHED by default) and
 * records a version. Every check runs before anything is written; returns the new revision.
 */
async function publishEntry(
  ctx: MutationCtx,
  args: EntryAction & { locales?: string[] | undefined; toStage?: string | undefined },
): Promise<number> {
  const { entry, environment, userId } = args;
  const toStage = args.toStage ?? PUBLISHED;
  if (toStage === DRAFT || !environment.stages.some((stage) => stage.apiId === toStage)) {
    fail("VALIDATION_FAILED", `Can't publish to stage "${toStage}"`);
  }
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = modelById(snapshot, entry.modelId);
  const draftDocs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id).eq("stage", DRAFT))
    .collect();
  const neutral = draftDocs.find((doc) => doc.locale === NEUTRAL_LOCALE);
  if (!neutral) fail("NOT_FOUND", "The entry has no draft");
  const localeDocs = draftDocs.filter((doc) => doc.locale !== NEUTRAL_LOCALE);
  const locales = args.locales ?? localeDocs.map((doc) => doc.locale);
  const selected = locales.map((locale) => {
    const doc = localeDocs.find((candidate) => candidate.locale === locale);
    if (!doc) fail("VALIDATION_FAILED", `The draft has no "${locale}" content`);
    return doc;
  });

  for (const doc of selected) {
    const apiData = toApi(model, snapshot, { ...neutral.data, ...doc.data });
    const result = validateEntryData(model, snapshot, apiData, { mode: "publish" });
    if (!result.ok) failValidation(result.errors, { locale: doc.locale });
  }
  const unique = { model, environmentId: environment._id, stage: toStage, entryId: entry._id };
  await assertUnique(ctx, { ...unique, locale: NEUTRAL_LOCALE, data: neutral.data });
  for (const doc of selected)
    await assertUnique(ctx, { ...unique, locale: doc.locale, data: doc.data });

  const now = Date.now();
  const revision = entry.revision + 1;
  for (const doc of [neutral, ...selected]) {
    await writeDocument(ctx, {
      entry,
      stage: toStage,
      locale: doc.locale,
      data: doc.data,
      model,
      userId,
      now,
      publishedAt: now,
    });
    await ctx.db.insert("entryVersions", {
      projectId: entry.projectId,
      environmentId: entry.environmentId,
      entryId: entry._id,
      revision,
      stage: toStage,
      locale: doc.locale,
      data: doc.data,
      createdBy: userId,
    });
  }
  await ctx.db.patch(entry._id, { revision, firstPublishedAt: entry.firstPublishedAt ?? now });
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "entry.publish",
    targetType: "entry",
    targetId: entry._id,
    details: { stage: toStage, locales, revision },
  });
  await emitEntryEvent(ctx, {
    event: "entry.publish",
    environment,
    snapshot,
    entry,
    model,
    stage: toStage,
    locales,
    actorId: userId,
  });
  return revision;
}

/** Removes the entry from a stage, or only some locales of it. */
export const unpublish = mutation({
  args: {
    entryId: v.id("entries"),
    fromStage: v.optional(v.string()),
    locales: v.optional(v.array(v.string())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { entry, environment } = await loadEntry(ctx, args.entryId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:publish");
    await unpublishEntry(ctx, {
      entry,
      environment,
      userId,
      fromStage: args.fromStage,
      locales: args.locales,
    });
    return null;
  },
});

async function unpublishEntry(
  ctx: MutationCtx,
  args: EntryAction & { fromStage?: string | undefined; locales?: string[] | undefined },
): Promise<void> {
  const { entry, environment, userId } = args;
  const fromStage = args.fromStage ?? PUBLISHED;
  if (fromStage === DRAFT) fail("VALIDATION_FAILED", "Delete the entry to remove its draft");
  const docs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id).eq("stage", fromStage))
    .collect();
  const { locales } = args;
  for (const doc of docs) {
    if (!locales || locales.includes(doc.locale)) await deleteDocument(ctx, doc);
  }
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "entry.unpublish",
    targetType: "entry",
    targetId: entry._id,
    details: { stage: fromStage, ...(locales ? { locales } : {}) },
  });
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
  if (model) {
    await emitEntryEvent(ctx, {
      event: "entry.unpublish",
      environment,
      snapshot,
      entry,
      model,
      stage: fromStage,
      ...(locales ? { locales } : {}),
      actorId: userId,
    });
  }
}

export const remove = mutation({
  args: { entryId: v.id("entries") },
  returns: v.null(),
  handler: async (ctx, { entryId }) => {
    const { entry, environment } = await loadEntry(ctx, entryId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:delete");
    await removeEntry(ctx, { entry, environment, userId });
    return null;
  },
});

async function removeEntry(ctx: MutationCtx, args: EntryAction): Promise<void> {
  const { entry, environment, userId } = args;
  await deleteEntryEverywhere(ctx, entry._id);
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "entry.delete",
    targetType: "entry",
    targetId: entry._id,
    details: { modelId: entry.modelId },
  });
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
  if (model) {
    await emitEntryEvent(ctx, {
      event: "entry.delete",
      environment,
      snapshot,
      entry,
      model,
      stage: null,
      actorId: userId,
    });
  }
}

const MAX_BULK = 50;

const bulkActionV = v.union(
  v.object({ type: v.literal("publish"), toStage: v.optional(v.string()) }),
  v.object({ type: v.literal("unpublish"), fromStage: v.optional(v.string()) }),
  v.object({ type: v.literal("delete") }),
  /** Sets one field (by apiId) of each entry's DRAFT in `locale`. */
  v.object({ type: v.literal("set"), locale: v.string(), field: v.string(), value: v.any() }),
);

/**
 * Runs one action on up to 50 entries of a project. Each entry succeeds or fails on its own:
 * the checks of every action run before it writes, so a failed entry changes nothing, and the
 * others go ahead. Returns which entries failed and why.
 */
export const bulk = mutation({
  args: { entryIds: v.array(v.id("entries")), action: bulkActionV },
  returns: v.object({
    succeeded: v.array(v.id("entries")),
    failed: v.array(v.object({ entryId: v.id("entries"), message: v.string() })),
  }),
  handler: async (ctx, { entryIds, action }) => {
    if (entryIds.length > MAX_BULK) {
      fail("VALIDATION_FAILED", `Change at most ${MAX_BULK} entries at once`);
    }
    const permission =
      action.type === "delete"
        ? "content:delete"
        : action.type === "set"
          ? "content:update"
          : "content:publish";
    const succeeded: Id<"entries">[] = [];
    const failed: { entryId: Id<"entries">; message: string }[] = [];
    const access = new Map<Id<"projects">, string>();
    for (const entryId of new Set(entryIds)) {
      const { entry, environment } = await loadEntry(ctx, entryId);
      let userId = access.get(entry.projectId);
      if (userId === undefined) {
        userId = (await requirePermission(ctx, entry.projectId, permission)).userId;
        access.set(entry.projectId, userId);
      }
      const target = { entry, environment, userId };
      try {
        if (action.type === "publish") {
          await publishEntry(ctx, { ...target, toStage: action.toStage });
        } else if (action.type === "unpublish") {
          await unpublishEntry(ctx, { ...target, fromStage: action.fromStage });
        } else if (action.type === "delete") {
          await removeEntry(ctx, target);
        } else {
          await updateDraft(ctx, {
            ...target,
            locale: action.locale,
            data: { [action.field]: action.value },
          });
        }
        succeeded.push(entryId);
      } catch (error) {
        // Only the checks' own errors: they're raised before the entry is written.
        if (!(error instanceof ConvexError)) throw error;
        const data: unknown = error.data;
        const message =
          typeof data === "object" && data !== null && "message" in data
            ? String(data.message)
            : "Failed";
        failed.push({ entryId, message });
      }
    }
    return { succeeded, failed };
  },
});

export const versions = query({
  args: { entryId: v.id("entries") },
  returns: v.array(
    v.object({
      revision: v.number(),
      stage: v.string(),
      locale: v.string(),
      createdAt: v.number(),
      createdBy: v.string(),
    }),
  ),
  handler: async (ctx, { entryId }) => {
    const { environment } = await loadEntry(ctx, entryId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const rows = await ctx.db
      .query("entryVersions")
      .withIndex("by_entry_revision", (q) => q.eq("entryId", entryId))
      .order("desc")
      .take(100);
    return rows.map((row) => ({
      revision: row.revision,
      stage: row.stage,
      locale: row.locale,
      createdAt: row._creationTime,
      createdBy: row.createdBy,
    }));
  },
});

/** Full-text search over the searchable fields of one model, stage and locale. */
export const search = query({
  args: {
    environmentId: v.id("environments"),
    modelApiId: v.string(),
    stage: v.string(),
    locale: v.string(),
    text: v.string(),
  },
  handler: async (ctx, args): Promise<EntryView[]> => {
    const environment = await loadEnvironment(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = getModelByApiId(snapshot, args.modelApiId);
    // Localized text lives in the locale document and neutral text in "*": search both.
    const hits = await Promise.all(
      [args.locale, NEUTRAL_LOCALE].map((locale) =>
        ctx.db
          .query("entryDocuments")
          .withSearchIndex("search_text", (q) =>
            q
              .search("searchText", args.text)
              .eq("environmentId", environment._id)
              .eq("modelId", model.id)
              .eq("stage", args.stage)
              .eq("locale", locale),
          )
          .take(20),
      ),
    );
    const entryIds = [...new Set(hits.flat().map((doc) => doc.entryId))].slice(0, 20);
    const views = await Promise.all(
      entryIds.map(async (entryId) => {
        const entry = await ctx.db.get(entryId);
        return entry
          ? await describeEntry(ctx, {
              entry,
              snapshot,
              stage: args.stage,
              chain: localeChain(environment, args.locale),
            })
          : null;
      }),
    );
    return views.filter((view) => view !== null);
  },
});

/** What pickers and reference fields show for an entry: its title, model and stages. */
const summaryV = v.object({
  id: v.id("entries"),
  modelApiId: v.string(),
  title: v.union(v.string(), v.null()),
  documentInStages: v.array(v.string()),
  updatedAt: v.number(),
});

/** The title field's value, when the model has a title field and the entry a text value. */
function titleOf(model: ModelDef | undefined, view: EntryView): string | null {
  const titleField = model?.fields.find((field) => field.id === model.titleFieldId);
  const value = titleField ? view.data[titleField.apiId] : undefined;
  return typeof value === "string" && value.length > 0 ? value : null;
}

/** Summaries of `entryIds` in draft, in order; null for ids that aren't entries here. */
async function summarize(
  ctx: QueryCtx,
  environment: Doc<"environments">,
  snapshot: SchemaSnapshot,
  entryIds: readonly string[],
  locale: string,
) {
  const chain = localeChain(environment, locale);
  return await Promise.all(
    entryIds.map(async (id) => {
      const entryId = ctx.db.normalizeId("entries", id);
      const entry = entryId ? await ctx.db.get(entryId) : null;
      if (!entry || entry.environmentId !== environment._id) return null;
      const view = await describeEntry(ctx, { entry, snapshot, stage: DRAFT, chain });
      if (!view) return null;
      const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
      return {
        id: view.id,
        modelApiId: view.modelApiId,
        title: titleOf(model, view),
        documentInStages: view.documentInStages,
        updatedAt: view.updatedAt,
      };
    }),
  );
}

/** Summaries of referenced or embedded entries, for showing them in the editor. */
export const summaries = query({
  args: {
    environmentId: v.id("environments"),
    entryIds: v.array(v.string()),
    locale: v.string(),
  },
  returns: v.array(v.union(summaryV, v.null())),
  handler: async (ctx, args) => {
    const environment = await loadEnvironment(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    if (args.entryIds.length > MAX_PAGE_SIZE) {
      fail("VALIDATION_FAILED", `Ask for at most ${MAX_PAGE_SIZE} entries at once`);
    }
    const snapshot = await loadSnapshot(ctx, environment._id);
    return await summarize(ctx, environment, snapshot, args.entryIds, args.locale);
  },
});

const PICK_LIMIT = 20;
/** How many recent drafts per model a title search looks through. */
const TITLE_SCAN = 200;

/**
 * Entries to choose from for a reference or an embed, newest first: the most recently edited
 * drafts of the allowed models, or, with `text`, those whose title contains it (among each
 * model's recent drafts) or whose searchable fields match it.
 */
export const pick = query({
  args: {
    environmentId: v.id("environments"),
    modelIds: v.array(v.string()),
    locale: v.string(),
    text: v.string(),
  },
  returns: v.array(summaryV),
  handler: async (ctx, args) => {
    const environment = await loadEnvironment(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const models = snapshot.models.filter(
      (model) => args.modelIds.includes(model.id) && model.kind !== "component",
    );
    const text = args.text.trim();
    const recentDocs = (modelId: string, locale: string, take: number) =>
      ctx.db
        .query("entryDocuments")
        .withIndex("by_list", (q) =>
          q
            .eq("environmentId", environment._id)
            .eq("modelId", modelId)
            .eq("stage", DRAFT)
            .eq("locale", locale),
        )
        .order("desc")
        .take(take);

    const found = new Map<string, number>();
    const add = (doc: Doc<"entryDocuments">) => {
      found.set(doc.entryId, Math.max(found.get(doc.entryId) ?? 0, doc.updatedAt));
    };
    for (const model of models) {
      if (!text) {
        for (const doc of await recentDocs(model.id, NEUTRAL_LOCALE, PICK_LIMIT)) add(doc);
        continue;
      }
      const needle = text.toLocaleLowerCase();
      const titleField = model.fields.find((field) => field.id === model.titleFieldId);
      if (titleField) {
        const docs = await recentDocs(
          model.id,
          titleField.localized ? args.locale : NEUTRAL_LOCALE,
          TITLE_SCAN,
        );
        for (const doc of docs) {
          const title = doc.data[titleField.id];
          if (typeof title === "string" && title.toLocaleLowerCase().includes(needle)) add(doc);
        }
      }
      for (const locale of [args.locale, NEUTRAL_LOCALE]) {
        const hits = await ctx.db
          .query("entryDocuments")
          .withSearchIndex("search_text", (q) =>
            q
              .search("searchText", text)
              .eq("environmentId", environment._id)
              .eq("modelId", model.id)
              .eq("stage", DRAFT)
              .eq("locale", locale),
          )
          .take(PICK_LIMIT);
        for (const doc of hits) add(doc);
      }
    }
    const entryIds = [...found.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, PICK_LIMIT)
      .map(([entryId]) => entryId);
    const results = await summarize(ctx, environment, snapshot, entryIds, args.locale);
    return results.filter((summary) => summary !== null);
  },
});
