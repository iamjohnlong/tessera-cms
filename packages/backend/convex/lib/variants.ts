import {
  type ApiData,
  DEFAULT_MAX_VARIANTS,
  MAX_VARIANT_SEGMENTS,
  type ModelDef,
  mergeLocalized,
  type SchemaSnapshot,
  splitLocalized,
  toApi,
  toStored,
  validateEntryData,
  variantFields,
  variantModel,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { audit } from "./audit";
import { bannedTermIssues } from "./brandKit";
import { recordVariantChange } from "./changes";
import type { QueryScope } from "./contentQuery";
import { assertCanActOnEntry, assertCanEdit, type ContentGuard } from "./contentRules";
import { getDocument, mergeLocales, NEUTRAL_LOCALE } from "./entryStore";
import { type EntryView, localeChain } from "./entryView";
import { assertLocale, checkReferences, DRAFT, modelById, PUBLISHED } from "./entryWrites";
import { fail, failValidation } from "./errors";
import { assertWritable } from "./freezes";
import { PublishIssues } from "./publishIssues";
import { loadSnapshot } from "./snapshot";
import { assertCanPublishToStage } from "./stages";
import { assertNotTrashed } from "./trash";
import {
  allVariantDocs,
  deleteVariantEverywhere,
  entryVariants,
  mergeVariantDocs,
  stagesOf,
  variantStageDocs,
  writeVariantDocument,
} from "./variantStore";
import { emitWebhookEvent } from "./webhooks";
import { assertEditable, assertPublishAllowed } from "./workflows";

/**
 * Variants (PERS-01, docs/VARIANTS.md): the write path of an entry's variants, and how the
 * content APIs read them. A variant targets segments and overrides the entry's `variant` fields;
 * it's drafted, validated, published and unpublished on its own, with the same checks as the
 * entry (freezes, workflows, stage permissions, content rules, brand kit), and every change is
 * a change of the entry in the change feed, which purges the entry's cached reads.
 */

const MAX_NAME_LENGTH = 80;

// ---------------------------------------------------------------------------------------------
// Settings and segments

/** How many variants one entry may have in the environment. */
export async function maxVariantsOf(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
): Promise<number> {
  const row = await ctx.db
    .query("variantSettings")
    .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
    .unique();
  return row?.maxVariantsPerEntry ?? DEFAULT_MAX_VARIANTS;
}

/** The environment's segments, by id. */
export async function segmentsById(
  ctx: QueryCtx | MutationCtx,
  environmentId: Id<"environments">,
): Promise<Map<string, Doc<"segments">>> {
  const rows = await ctx.db
    .query("segments")
    .withIndex("by_env_apiId", (q) => q.eq("environmentId", environmentId))
    .collect();
  return new Map(rows.map((row) => [row._id, row]));
}

/** `ids` as segments of the environment: at least one, without repeats, all existing. */
async function checkSegments(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  ids: readonly Id<"segments">[],
): Promise<Id<"segments">[]> {
  const unique = [...new Set(ids)];
  if (unique.length === 0) fail("VALIDATION_FAILED", "Choose at least one segment");
  if (unique.length > MAX_VARIANT_SEGMENTS) {
    fail("VALIDATION_FAILED", `A variant can target at most ${MAX_VARIANT_SEGMENTS} segments`);
  }
  const segments = await segmentsById(ctx, environmentId);
  for (const id of unique) {
    if (!segments.has(id)) fail("VALIDATION_FAILED", "A chosen segment doesn't exist");
  }
  return unique;
}

function checkName(name: string | undefined): string | undefined {
  const trimmed = name?.trim();
  if (trimmed && trimmed.length > MAX_NAME_LENGTH) {
    fail("VALIDATION_FAILED", `A variant name has at most ${MAX_NAME_LENGTH} characters`);
  }
  return trimmed || undefined;
}

/**
 * Sends a `variant.*` webhook event (docs/WEBHOOKS.md): the entry block as for entry events,
 * plus the variant with its segments by apiId.
 */
async function emitVariantEvent(
  ctx: MutationCtx,
  args: VariantAction & {
    event: "variant.publish" | "variant.unpublish" | "variant.delete";
    model: ModelDef;
    segments: Map<string, Doc<"segments">>;
    stage: string | null;
    locales?: string[] | undefined;
  },
): Promise<void> {
  const { variant, entry, environment, model, segments } = args;
  await emitWebhookEvent(ctx, {
    environment,
    event: args.event,
    actorId: args.userId,
    entry: {
      id: entry._id,
      modelId: model.id,
      modelApiId: model.apiId,
      stage: args.stage,
      ...(args.locales ? { locales: args.locales } : {}),
    },
    variant: {
      id: variant._id,
      name: variant.name ?? null,
      segments: variant.segmentIds.flatMap((id) => segments.get(id)?.apiId ?? []),
    },
  });
}

/** A variant in words, for the audit log and the activity feed: its name, or its segments'. */
function variantLabel(
  variant: Doc<"entryVariants">,
  segments: Map<string, Doc<"segments">>,
): string {
  return (
    variant.name ?? variant.segmentIds.flatMap((id) => segments.get(id)?.name ?? []).join(", ")
  );
}

// ---------------------------------------------------------------------------------------------
// Writes

export interface VariantTarget {
  entry: Doc<"entries">;
  environment: Doc<"environments">;
  userId: string;
}

export interface VariantAction extends VariantTarget {
  variant: Doc<"entryVariants">;
}

/** The entry's schema, failing when its model has no variant fields. */
async function variantSchema(
  ctx: QueryCtx | MutationCtx,
  entry: Doc<"entries">,
): Promise<{ snapshot: SchemaSnapshot; model: ModelDef }> {
  const snapshot = await loadSnapshot(ctx, entry.environmentId);
  const model = modelById(snapshot, entry.modelId);
  if (variantFields(model).length === 0) {
    fail("VALIDATION_FAILED", `${model.displayName} has no variant fields`);
  }
  return { snapshot, model };
}

/** The entry's DRAFT in `locale` (neutral fields merged in), by apiId. */
async function baseDraft(
  ctx: MutationCtx,
  args: { entry: Doc<"entries">; model: ModelDef; snapshot: SchemaSnapshot; locale: string },
): Promise<{ data: ApiData; hasLocale: boolean }> {
  const neutral = await getDocument(ctx, args.entry._id, DRAFT, NEUTRAL_LOCALE);
  if (!neutral) fail("NOT_FOUND", "The entry has no draft");
  const localeDoc = await getDocument(ctx, args.entry._id, DRAFT, args.locale);
  return {
    data: toApi(
      args.model,
      args.snapshot,
      mergeLocalized(
        args.model,
        args.snapshot,
        neutral.data,
        localeDoc ? [{ locale: args.locale, data: localeDoc.data }] : [],
      ),
    ),
    hasLocale: localeDoc !== null,
  };
}

/**
 * The draft checks every variant edit runs before it writes: `data` (by apiId; null removes a
 * value, so the entry's own shows again) merged over the variant's `current` values must be
 * valid variant values, and the role may make the edit. Returns the variant's next values.
 */
async function nextDraft(
  ctx: MutationCtx,
  args: VariantTarget & {
    model: ModelDef;
    snapshot: SchemaSnapshot;
    locale: string;
    current: ApiData;
    data: Record<string, unknown>;
  },
): Promise<ApiData> {
  const { model, snapshot, environment } = args;
  const next: ApiData = { ...args.current };
  const written: ApiData = {};
  for (const [apiId, value] of Object.entries(args.data)) {
    if (value === null) delete next[apiId];
    else {
      next[apiId] = value;
      written[apiId] = value;
    }
  }
  const schema = variantModel(model, new Set(Object.keys(next)));
  const result = validateEntryData(schema, snapshot, next, { mode: "draft" });
  if (!result.ok) failValidation(result.errors);
  // Rich text may embed entries: they must exist and be allowed (lib/entryWrites.ts).
  const referenceErrors = await checkReferences(ctx, schema, environment._id, written);
  if (referenceErrors.length > 0) failValidation(referenceErrors);
  // Content permissions: the rules judge the entry as this variant shows it (lib/contentRules.ts).
  const base = await baseDraft(ctx, args);
  await assertCanEdit(ctx, {
    environment,
    userId: args.userId,
    snapshot,
    model,
    action: "update",
    locale: args.locale,
    current: { ...base.data, ...args.current },
    before: base.hasLocale ? { ...base.data, ...args.current } : undefined,
    after: { ...base.data, ...next },
    input: args.data,
  });
  return next;
}

/** Writes a variant's DRAFT values in `locale`: non-localized ones to `*`, the rest to `locale`. */
async function writeDraft(
  ctx: MutationCtx,
  args: {
    variant: Doc<"entryVariants">;
    model: ModelDef;
    snapshot: SchemaSnapshot;
    locale: string;
    data: ApiData;
    userId: string;
    now: number;
  },
): Promise<void> {
  const { variant, model, snapshot, userId, now } = args;
  const stored = toStored(variantModel(model, new Set()), snapshot, args.data);
  const { neutral, localized } = splitLocalized(model, snapshot, stored);
  const write = { variant, stage: DRAFT, userId, now };
  await writeVariantDocument(ctx, { ...write, locale: NEUTRAL_LOCALE, data: neutral });
  await writeVariantDocument(ctx, { ...write, locale: args.locale, data: localized });
}

/** The freeze and workflow checks of a draft edit of the entry's variants. */
async function assertDraftWritable(ctx: MutationCtx, args: VariantTarget): Promise<void> {
  const { entry, environment, userId } = args;
  assertNotTrashed(entry); // Trash (lib/trash.ts)
  // Content freeze: variants are drafts of the entry's model (lib/freezes.ts).
  await assertWritable(ctx, {
    environment,
    modelId: entry.modelId,
    action: "edit",
    userId,
    entryId: entry._id,
  });
  // Review workflows: a step that locks the entry locks its variants (lib/workflows.ts).
  await assertEditable(ctx, { entry, environment });
}

/**
 * Adds a variant for `segmentIds` to the entry, its DRAFT holding `data` in `locale` (or the
 * default locale). Fails with VARIANT_LIMIT when the entry has as many as the environment allows.
 */
export async function createVariant(
  ctx: MutationCtx,
  args: VariantTarget & {
    segmentIds: Id<"segments">[];
    name?: string | undefined;
    locale?: string | undefined;
    data: Record<string, unknown>;
  },
): Promise<Id<"entryVariants">> {
  const { entry, environment, userId } = args;
  await assertDraftWritable(ctx, args);
  const { snapshot, model } = await variantSchema(ctx, entry);
  const locale = args.locale ?? environment.defaultLocale;
  assertLocale(environment, locale);
  const existing = await entryVariants(ctx, entry._id);
  const max = await maxVariantsOf(ctx, environment._id);
  if (existing.length >= max) {
    fail("VARIANT_LIMIT", `An entry can have at most ${max} variants`, { max });
  }
  const segmentIds = await checkSegments(ctx, environment._id, args.segmentIds);
  const name = checkName(args.name);
  const data = await nextDraft(ctx, { ...args, model, snapshot, locale, current: {} });

  const now = Date.now();
  const variantId = await ctx.db.insert("entryVariants", {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    modelId: entry.modelId,
    entryId: entry._id,
    ...(name ? { name } : {}),
    segmentIds,
    position: (existing.at(-1)?.position ?? 0) + 1,
    revision: 0,
    createdBy: userId,
    updatedBy: userId,
    updatedAt: now,
  });
  const variant = (await ctx.db.get(variantId)) as Doc<"entryVariants">;
  await writeDraft(ctx, { variant, model, snapshot, locale, data, userId, now });
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "variant.create",
    targetType: "entry",
    targetId: entry._id,
    details: { variantId, model: model.apiId, ...(name ? { name } : {}) },
  });
  await recordVariantChange(ctx, {
    action: "create",
    entry,
    model,
    variantId,
    stages: [DRAFT],
    locales: [locale],
  });
  return variantId;
}

/** Merges `data` into the variant's DRAFT in `locale`; null removes a value. */
export async function updateVariantDraft(
  ctx: MutationCtx,
  args: VariantAction & { locale: string; data: Record<string, unknown> },
): Promise<void> {
  const { variant, entry, environment, userId, locale } = args;
  await assertDraftWritable(ctx, args);
  assertLocale(environment, locale);
  const { snapshot, model } = await variantSchema(ctx, entry);
  const docs = await variantStageDocs(ctx, variant._id, DRAFT);
  const current = toApi(
    variantModel(model, new Set()),
    snapshot,
    mergeVariantDocs(model, docs, [locale]),
  );
  const data = await nextDraft(ctx, { ...args, model, snapshot, current });
  const now = Date.now();
  await writeDraft(ctx, { variant, model, snapshot, locale, data, userId, now });
  await ctx.db.patch(variant._id, { updatedAt: now, updatedBy: userId });
  await recordVariantChange(ctx, {
    action: "update",
    entry,
    model,
    variantId: variant._id,
    stages: [DRAFT],
    locales: [locale],
  });
}

/**
 * Renames a variant or changes its segments. Segments aren't staged: a published variant
 * targets its new segments at once, so its published reads are purged.
 */
export async function configureVariant(
  ctx: MutationCtx,
  args: VariantAction & { name?: string | null | undefined; segmentIds?: Id<"segments">[] },
): Promise<void> {
  const { variant, entry, environment, userId } = args;
  await assertDraftWritable(ctx, args);
  const { model } = await variantSchema(ctx, entry);
  const patch: Partial<Doc<"entryVariants">> = { updatedAt: Date.now(), updatedBy: userId };
  if (args.name !== undefined) patch.name = checkName(args.name ?? undefined);
  if (args.segmentIds) {
    patch.segmentIds = await checkSegments(ctx, environment._id, args.segmentIds);
  }
  await ctx.db.patch(variant._id, patch);
  const stages = stagesOf(await allVariantDocs(ctx, variant._id));
  await recordVariantChange(ctx, {
    action: "update",
    entry,
    model,
    variantId: variant._id,
    stages,
  });
}

/**
 * Copies the variant's DRAFT (all its locales, or `locales`) to `toStage` (PUBLISHED by default)
 * and records a version. The entry must be in that stage already: a variant only overrides an
 * entry that's there. Every check runs before anything is written; returns the new revision.
 */
export async function publishVariant(
  ctx: MutationCtx,
  args: VariantAction & { locales?: string[] | undefined; toStage?: string | undefined },
): Promise<number> {
  const { variant, entry, environment, userId } = args;
  assertNotTrashed(entry); // Trash (lib/trash.ts)
  const toStage = args.toStage ?? PUBLISHED;
  if (toStage === DRAFT || !environment.stages.some((stage) => stage.apiId === toStage)) {
    fail("VALIDATION_FAILED", `Can't publish to stage "${toStage}"`);
  }
  // Stages, freezes and workflows: as for publishing the entry (lib/entryWrites.ts).
  await assertCanPublishToStage(ctx, { projectId: entry.projectId, userId, stage: toStage });
  await assertWritable(ctx, {
    environment,
    modelId: entry.modelId,
    action: "publish",
    stage: toStage,
    userId,
    entryId: entry._id,
  });
  await assertPublishAllowed(ctx, { entry, environment, userId, toStage });
  const { snapshot, model } = await variantSchema(ctx, entry);
  if (!(await getDocument(ctx, entry._id, toStage, NEUTRAL_LOCALE))) {
    fail("VALIDATION_FAILED", `Publish the entry to ${toStage} before its variants`);
  }
  const draftDocs = await variantStageDocs(ctx, variant._id, DRAFT);
  const neutral = draftDocs.find((doc) => doc.locale === NEUTRAL_LOCALE);
  if (!neutral) fail("NOT_FOUND", "The variant has no draft");
  const localeDocs = draftDocs.filter((doc) => doc.locale !== NEUTRAL_LOCALE);
  const locales = args.locales ?? localeDocs.map((doc) => doc.locale);
  const selected = locales.map((locale) => {
    const doc = localeDocs.find((candidate) => candidate.locale === locale);
    if (!doc) fail("VALIDATION_FAILED", `The variant's draft has no "${locale}" content`);
    return doc;
  });
  // Content permissions: the role's rules on the entry, per published locale (lib/contentRules.ts).
  await assertCanActOnEntry(ctx, {
    entry,
    environment,
    userId,
    action: "publish",
    stage: toStage,
    locales,
  });

  // Every problem at once (PUB-08, lib/publishIssues.ts), per published locale: the variant's
  // own values, the problems the entry gets in the stage once the variant overrides it (not the
  // ones the entry has there anyway), embedded entries in its rich text, and banned terms.
  // Variant fields can't be unique (core variants.ts), so there's no uniqueness to check.
  const issues = new PublishIssues();
  const values = variantModel(model, new Set());
  const stageDocs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id).eq("stage", toStage))
    .collect();
  for (const doc of selected) {
    const data = toApi(values, snapshot, mergeVariantDocs(model, [neutral, doc], [doc.locale]));
    const schema = variantModel(model, new Set(Object.keys(data)));
    const at = { locale: doc.locale, model, snapshot, data };
    const own = validateEntryData(schema, snapshot, data, { mode: "publish" });
    if (!own.ok) issues.add(own.errors, at);
    const chain = localeChain(environment, doc.locale);
    const base = toApi(model, snapshot, mergeLocales(model, snapshot, stageDocs, chain));
    const merged = { ...base, ...data };
    const before = validateEntryData(model, snapshot, base, { mode: "publish" });
    const after = validateEntryData(model, snapshot, merged, { mode: "publish" });
    if (!after.ok) {
      const existing = new Set(
        before.ok ? [] : before.errors.map((error) => `${error.path}|${error.code}`),
      );
      const added = after.errors.filter((error) => !existing.has(`${error.path}|${error.code}`));
      issues.add(added, { ...at, data: merged });
    }
    issues.add(await checkReferences(ctx, schema, environment._id, data), at);
    // Brand kit: banned terms block publishing when the kit says so (lib/brandKit.ts).
    const terms = { environmentId: environment._id, model: schema, snapshot, locale: doc.locale };
    issues.add(await bannedTermIssues(ctx, { ...terms, data }), at);
  }
  issues.failIfAny();

  const now = Date.now();
  const revision = variant.revision + 1;
  for (const doc of [neutral, ...selected]) {
    await writeVariantDocument(ctx, {
      variant,
      stage: toStage,
      locale: doc.locale,
      data: doc.data,
      userId,
      now,
      publishedAt: now,
    });
    await ctx.db.insert("variantVersions", {
      projectId: entry.projectId,
      environmentId: entry.environmentId,
      entryId: entry._id,
      variantId: variant._id,
      revision,
      stage: toStage,
      locale: doc.locale,
      data: doc.data,
      createdBy: userId,
    });
  }
  await ctx.db.patch(variant._id, { revision });
  const segments = await segmentsById(ctx, environment._id);
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "variant.publish",
    targetType: "entry",
    targetId: entry._id,
    details: {
      variantId: variant._id,
      variant: variantLabel(variant, segments),
      stage: toStage,
      locales,
      revision,
    },
  });
  await recordVariantChange(ctx, {
    action: "publish",
    entry,
    model,
    variantId: variant._id,
    stages: [toStage],
    locales,
  });
  await emitVariantEvent(ctx, {
    ...args,
    event: "variant.publish",
    model,
    segments,
    stage: toStage,
    locales,
  });
  return revision;
}

/** Removes the variant from a stage (PUBLISHED by default), or only some locales of it. */
export async function unpublishVariant(
  ctx: MutationCtx,
  args: VariantAction & { fromStage?: string | undefined; locales?: string[] | undefined },
): Promise<void> {
  const { variant, entry, environment, userId, locales } = args;
  assertNotTrashed(entry); // Trash (lib/trash.ts)
  const fromStage = args.fromStage ?? PUBLISHED;
  if (fromStage === DRAFT) fail("VALIDATION_FAILED", "Delete the variant to remove its draft");
  if (!environment.stages.some((stage) => stage.apiId === fromStage)) {
    fail("VALIDATION_FAILED", `Can't unpublish from stage "${fromStage}"`);
  }
  await assertCanPublishToStage(ctx, { projectId: entry.projectId, userId, stage: fromStage });
  await assertWritable(ctx, {
    environment,
    modelId: entry.modelId,
    action: "unpublish",
    stage: fromStage,
    userId,
    entryId: entry._id,
  });
  await assertCanActOnEntry(ctx, {
    entry,
    environment,
    userId,
    action: "unpublish",
    stage: fromStage,
    locales,
  });
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = modelById(snapshot, entry.modelId);
  for (const doc of await variantStageDocs(ctx, variant._id, fromStage)) {
    if (!locales || locales.includes(doc.locale)) await ctx.db.delete(doc._id);
  }
  const segments = await segmentsById(ctx, environment._id);
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "variant.unpublish",
    targetType: "entry",
    targetId: entry._id,
    details: {
      variantId: variant._id,
      variant: variantLabel(variant, segments),
      stage: fromStage,
      ...(locales ? { locales } : {}),
    },
  });
  await recordVariantChange(ctx, {
    action: "unpublish",
    entry,
    model,
    variantId: variant._id,
    stages: [fromStage],
    locales,
  });
  await emitVariantEvent(ctx, {
    ...args,
    event: "variant.unpublish",
    model,
    segments,
    stage: fromStage,
  });
}

/**
 * Deletes the variant everywhere: its draft, every stage it's published to, and its versions.
 * Callers check the publish permission when it's published (`stagesOf`).
 */
export async function removeVariant(ctx: MutationCtx, args: VariantAction): Promise<void> {
  const { variant, entry, environment, userId } = args;
  await assertDraftWritable(ctx, args);
  const stages = stagesOf(await allVariantDocs(ctx, variant._id));
  for (const stage of stages) {
    if (stage === DRAFT) continue;
    await assertCanPublishToStage(ctx, { projectId: entry.projectId, userId, stage });
    await assertWritable(ctx, {
      environment,
      modelId: entry.modelId,
      action: "unpublish",
      stage,
      userId,
      entryId: entry._id,
    });
  }
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = modelById(snapshot, entry.modelId);
  await deleteVariantEverywhere(ctx, variant._id);
  const segments = await segmentsById(ctx, environment._id);
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "variant.delete",
    targetType: "entry",
    targetId: entry._id,
    details: {
      variantId: variant._id,
      variant: variantLabel(variant, segments),
      ...(variant.name ? { name: variant.name } : {}),
    },
  });
  await recordVariantChange(ctx, {
    action: "delete",
    entry,
    model,
    variantId: variant._id,
    stages,
  });
  await emitVariantEvent(ctx, { ...args, event: "variant.delete", model, segments, stage: null });
}

// ---------------------------------------------------------------------------------------------
// Reads (the content APIs)

/** A variant as the content APIs read it in one stage and locale chain. */
export interface VariantView {
  id: Id<"entryVariants">;
  name: string | null;
  /** The segments it targets, by apiId. */
  segments: string[];
  stage: string;
  updatedAt: number;
  publishedAt: number | null;
  /** Locales with a document in this stage. */
  localizations: string[];
  /** Its values for the model's variant fields, by apiId; fields it doesn't set are left out. */
  data: ApiData;
}

/**
 * The entry's variants in `stage`, in order, their localized values from the first locale in
 * `chain` that has them; `guard` leaves out hidden fields.
 */
export async function describeVariants(
  ctx: QueryCtx | MutationCtx,
  args: {
    entryId: Id<"entries">;
    model: ModelDef;
    snapshot: SchemaSnapshot;
    stage: string;
    chain: readonly string[];
    segments: ReadonlyMap<string, Doc<"segments">>;
    guard?: ContentGuard | undefined;
  },
): Promise<VariantView[]> {
  const { model, stage } = args;
  if (variantFields(model).length === 0) return [];
  const docs = await ctx.db
    .query("variantDocuments")
    .withIndex("by_entry_stage", (q) => q.eq("entryId", args.entryId).eq("stage", stage))
    .collect();
  if (docs.length === 0) return [];
  const values = variantModel(model, new Set());
  const views: VariantView[] = [];
  for (const variant of await entryVariants(ctx, args.entryId)) {
    const own = docs.filter((doc) => doc.variantId === variant._id);
    const neutral = own.find((doc) => doc.locale === NEUTRAL_LOCALE);
    if (!neutral) continue;
    const data = toApi(values, args.snapshot, mergeVariantDocs(model, own, args.chain));
    views.push({
      id: variant._id,
      name: variant.name ?? null,
      segments: variant.segmentIds.flatMap((id) => {
        const segment = args.segments.get(id);
        return segment ? [segment.apiId] : [];
      }),
      stage,
      updatedAt: neutral.updatedAt,
      publishedAt: neutral.publishedAt ?? null,
      localizations: own.map((doc) => doc.locale).filter((locale) => locale !== NEUTRAL_LOCALE),
      data: args.guard ? args.guard.strip(model.id, data) : data,
    });
  }
  return views;
}

/** What one request has read of variants, shared by its resolvers (keyed by `scope.views`). */
interface RequestVariants {
  segments?: Promise<Map<string, Doc<"segments">>>;
  variants: Map<string, Promise<VariantView[]>>;
}
const requests = new WeakMap<object, RequestVariants>();

/** The variants of the entry `view` shows, in the scope's stage and locale chain. */
export function scopeVariants(scope: QueryScope, view: EntryView): Promise<VariantView[]> {
  const model = scope.snapshot.models.find((candidate) => candidate.apiId === view.modelApiId);
  if (!model?.variants) return Promise.resolve([]);
  let request = requests.get(scope.views);
  if (!request) {
    request = { variants: new Map() };
    requests.set(scope.views, request);
  }
  const key = `${view.id}|${scope.stage}|${scope.chain.join(",")}`;
  let variants = request.variants.get(key);
  if (!variants) {
    request.segments ??= segmentsById(scope.ctx, scope.environment._id);
    const segments = request.segments;
    variants = (async () =>
      await describeVariants(scope.ctx, {
        entryId: view.id,
        model,
        snapshot: scope.snapshot,
        stage: scope.stage,
        chain: scope.chain,
        segments: await segments,
        guard: scope.guard,
      }))();
    request.variants.set(key, variants);
  }
  return variants;
}

/**
 * The entry's variants that target any of `segments` (apiIds, in priority order), best first:
 * those targeting the earliest segment, and among them the entry's order. All of them without
 * `segments`. Unknown segments match nothing.
 */
export async function matchingVariants(
  scope: QueryScope,
  view: EntryView,
  segments: readonly string[] | null | undefined,
): Promise<VariantView[]> {
  const variants = await scopeVariants(scope, view);
  if (!segments) return variants;
  const rank = (variant: VariantView) => {
    const ranks = variant.segments
      .map((segment) => segments.indexOf(segment))
      .filter((i) => i >= 0);
    return ranks.length > 0 ? Math.min(...ranks) : -1;
  };
  return variants
    .map((variant, order) => ({ variant, order, rank: rank(variant) }))
    .filter((item) => item.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.order - b.order)
    .map((item) => item.variant);
}

/** The variant a read for the scope's segments shows the entry with; null when none applies. */
export async function appliedVariant(
  scope: QueryScope,
  view: EntryView,
): Promise<VariantView | null> {
  if (!scope.segments || scope.segments.length === 0) return null;
  const [first] = await matchingVariants(scope, view, scope.segments);
  return first ?? null;
}

/** The entry's data as a read for the scope's segments shows it: its variant's values first. */
export async function variantData(scope: QueryScope, view: EntryView): Promise<ApiData> {
  const variant = await appliedVariant(scope, view);
  return variant ? { ...view.data, ...variant.data } : view.data;
}
