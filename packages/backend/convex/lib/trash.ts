import {
  localizationDrift,
  type ModelDef,
  pruneOverlays,
  replayLocalizedToggles,
  type SchemaSnapshot,
  type StoredData,
} from "@tessera-cms/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { audit } from "./audit";
import { recordPurge, recordRestore } from "./changes";
import { cacheTag, enqueuePurge } from "./delivery";
import {
  assertUnique,
  deleteDocument,
  deleteEntryEverywhere,
  mergeLocales,
  NEUTRAL_LOCALE,
  stageDocuments,
  writeDocument,
} from "./entryStore";
import type { EntryAction } from "./entryWrites";
import { fail } from "./errors";
import { pairedTargets } from "./inverseRefs";
import { forgetPurgedEntry } from "./publishing";
import { loadSnapshot } from "./snapshot";
import { emitWebhookEvent } from "./webhooks";

/**
 * The trash. Deleting an entry moves its documents (every stage and locale) into
 * `trashedDocuments` and marks the `entries` row with `deletedAt`; the documents' index and
 * reference rows go with them, so no list, API, search or reference sees the entry. Its id, its
 * published versions and its draft history stay, so a restore brings it back as it was and
 * references to it resolve again. After the restore window a cron purges it for good.
 */

const DRAFT = "DRAFT";
const DAY_MS = 24 * 60 * 60 * 1000;
export const DEFAULT_TRASH_RETENTION_DAYS = 30;

/** How long trashed entries stay restorable: `TESSERA_TRASH_RETENTION_DAYS`, else 30 days. */
export function trashRetentionMs(): number {
  const days = Number(process.env.TESSERA_TRASH_RETENTION_DAYS);
  return (Number.isFinite(days) && days > 0 ? days : DEFAULT_TRASH_RETENTION_DAYS) * DAY_MS;
}

/** Fails for an entry in the trash: it has to be restored before anything else changes it. */
export function assertNotTrashed(entry: Doc<"entries">): void {
  if (entry.deletedAt !== undefined) {
    fail("NOT_FOUND", "The entry is in the trash; restore it first");
  }
}

/** Moves an entry's documents to the trash and marks it deleted. */
export async function moveToTrash(ctx: MutationCtx, args: EntryAction): Promise<void> {
  const { entry, environment, userId } = args;
  assertNotTrashed(entry);
  const docs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id))
    .collect();
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
  const titleField = model?.fields.find((field) => field.id === model.titleFieldId);
  const draft = model
    ? mergeLocales(
        model,
        snapshot,
        docs.filter((doc) => doc.stage === DRAFT),
        [environment.defaultLocale, ...environment.locales.map((locale) => locale.code)],
      )
    : {};
  const title = titleField ? draft[titleField.id] : undefined;

  for (const doc of docs) {
    await ctx.db.insert("trashedDocuments", {
      entryId: entry._id,
      stage: doc.stage,
      locale: doc.locale,
      data: doc.data,
      updatedAt: doc.updatedAt,
      updatedBy: doc.updatedBy,
      ...(doc.publishedAt === undefined ? {} : { publishedAt: doc.publishedAt }),
      // Slug templates: the draft's last outputs go along, so a restored slug still follows.
      ...(doc.slugOutputs === undefined ? {} : { slugOutputs: doc.slugOutputs }),
    });
    await deleteDocument(ctx, doc);
  }
  const now = Date.now();
  await ctx.db.insert("trash", {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    entryId: entry._id,
    modelId: entry.modelId,
    title: typeof title === "string" && title !== "" ? title : null,
    stages: [
      ...new Set(
        docs
          .filter((doc) => doc.locale === NEUTRAL_LOCALE && doc.stage !== DRAFT)
          .map((doc) => doc.stage),
      ),
    ],
    deletedAt: now,
    deletedBy: userId,
  });
  await ctx.db.patch(entry._id, { deletedAt: now, deletedBy: userId });
}

/**
 * The trashed documents of one stage laid out for the model as it is now: fields deleted since
 * are dropped, and a field whose localization changed meanwhile moves between the neutral
 * document and the default locale's, as the schema change did for live entries. Component
 * fields and the fields inside components move like the schema change moved live entries:
 * the changes are read off where values sit (`localizationDrift`) and replayed
 * (`replayLocalizedToggles`, docs/LOCALIZATION.md).
 */
function layOut(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  docs: readonly Doc<"trashedDocuments">[],
  environment: Doc<"environments">,
): Map<string, StoredData> {
  const { defaultLocale } = environment;
  const neutralDoc = docs.find((doc) => doc.locale === NEUTRAL_LOCALE);
  const defaultDoc = docs.find((doc) => doc.locale === defaultLocale);
  const laid = new Map<string, StoredData>([[NEUTRAL_LOCALE, {}]]);
  for (const doc of docs) if (doc.locale !== NEUTRAL_LOCALE) laid.set(doc.locale, {});
  const put = (locale: string, fieldId: string, value: unknown) => {
    const data = laid.get(locale) ?? {};
    data[fieldId] = value;
    laid.set(locale, data);
  };
  const trashed = stageDocuments(docs);
  const stage = replayLocalizedToggles({
    modelId: model.id,
    after: snapshot,
    toggles: localizationDrift(model, snapshot, trashed),
    docs: trashed,
    defaultLocale,
    chains: Object.fromEntries(
      environment.locales.map((locale) => [locale.code, [locale.code, ...locale.fallbacks]]),
    ),
  });
  for (const field of model.fields) {
    if (field.type === "component") continue;
    if (field.localized) {
      let found = false;
      for (const doc of docs) {
        if (doc.locale === NEUTRAL_LOCALE || !(field.id in doc.data)) continue;
        put(doc.locale, field.id, doc.data[field.id]);
        found = true;
      }
      if (!found && neutralDoc && field.id in neutralDoc.data) {
        put(defaultLocale, field.id, neutralDoc.data[field.id]);
      }
    } else if (neutralDoc && field.id in neutralDoc.data) {
      put(NEUTRAL_LOCALE, field.id, neutralDoc.data[field.id]);
    } else if (defaultDoc && field.id in defaultDoc.data) {
      put(NEUTRAL_LOCALE, field.id, defaultDoc.data[field.id]);
    }
  }
  // Component values (structure, overlays, localized copies) as laid out for the schema now.
  for (const field of model.fields) {
    if (field.type !== "component") continue;
    if (field.id in stage.neutral) put(NEUTRAL_LOCALE, field.id, stage.neutral[field.id]);
    for (const [locale, data] of Object.entries(stage.locales)) {
      if (field.id in data) put(locale, field.id, data[field.id]);
    }
  }
  const structure = laid.get(NEUTRAL_LOCALE) ?? {};
  for (const [locale, data] of laid) {
    if (locale === NEUTRAL_LOCALE) continue;
    const pruned = pruneOverlays(model, snapshot, structure, data);
    if (pruned) laid.set(locale, pruned);
  }
  return laid;
}

export interface RestoreResult {
  /** Unique values another published entry took meanwhile: the draft needs a change. */
  conflicts: { field: string; value: string | number }[];
  /** Locales no longer configured, whose content was dropped. */
  droppedLocales: string[];
  /** Stages the entry was restored into. */
  stages: string[];
}

/** The UNIQUE_VIOLATION `assertUnique` raises for `data`, or null when the values are free. */
async function uniqueConflict(
  ctx: MutationCtx,
  args: {
    model: ModelDef;
    environmentId: Id<"environments">;
    stage: string;
    locale: string;
    data: StoredData;
    entryId: Id<"entries">;
  },
): Promise<{ field: string; value: string | number } | null> {
  try {
    await assertUnique(ctx, args);
    return null;
  } catch (error) {
    if (!(error instanceof ConvexError)) throw error;
    const data: unknown = error.data;
    if (
      typeof data === "object" &&
      data !== null &&
      "code" in data &&
      data.code === "UNIQUE_VIOLATION" &&
      "details" in data &&
      typeof data.details === "object" &&
      data.details !== null &&
      "field" in data.details &&
      "value" in data.details
    ) {
      const { field, value } = data.details;
      return { field: String(field), value: typeof value === "number" ? value : String(value) };
    }
    throw error;
  }
}

/**
 * Restores a trashed entry under its old id: always its draft, and with `published` the other
 * stages it was in (e.g. PUBLISHED) exactly as they were. Restoring a published state whose
 * unique values another entry took meanwhile fails with UNIQUE_VIOLATION before anything is
 * written; a draft-only restore succeeds and reports those conflicts instead.
 */
export async function restoreFromTrash(
  ctx: MutationCtx,
  args: EntryAction & { published: boolean },
): Promise<RestoreResult> {
  const { entry, environment, userId } = args;
  const item = await ctx.db
    .query("trash")
    .withIndex("by_entry", (q) => q.eq("entryId", entry._id))
    .unique();
  if (!item || entry.deletedAt === undefined) fail("NOT_FOUND", "The entry isn't in the trash");
  const snapshot = await loadSnapshot(ctx, environment._id);
  const model = snapshot.models.find((candidate) => candidate.id === entry.modelId);
  if (!model) fail("NOT_FOUND", "The entry's model was deleted; it can't be restored");
  if (model.kind === "singleton") {
    const live = await ctx.db
      .query("entries")
      .withIndex("by_env_model", (q) =>
        q.eq("environmentId", environment._id).eq("modelId", model.id),
      )
      .filter((q) => q.eq(q.field("deletedAt"), undefined))
      .first();
    if (live) {
      fail("SINGLETON_EXISTS", `"${model.apiId}" already has its entry`, { entryId: live._id });
    }
  }

  const trashed = await ctx.db
    .query("trashedDocuments")
    .withIndex("by_entry", (q) => q.eq("entryId", entry._id))
    .collect();
  const configured = new Set(environment.locales.map((locale) => locale.code));
  const droppedLocales = [
    ...new Set(
      trashed
        .map((doc) => doc.locale)
        .filter((locale) => locale !== NEUTRAL_LOCALE && !configured.has(locale)),
    ),
  ];
  const stageExists = (stage: string) => environment.stages.some((s) => s.apiId === stage);
  const stages = [
    DRAFT,
    ...(args.published
      ? [...new Set(trashed.map((doc) => doc.stage))].filter((s) => s !== DRAFT && stageExists(s))
      : []),
  ];
  const plans = stages.map((stage) => {
    const docs = trashed.filter((doc) => doc.stage === stage);
    const laid = layOut(model, snapshot, docs, environment);
    for (const locale of droppedLocales) laid.delete(locale);
    return {
      stage,
      laid,
      publishedAt: docs.find((doc) => doc.locale === NEUTRAL_LOCALE)?.publishedAt,
    };
  });

  // Every check runs before anything is written.
  const unique = { model, environmentId: environment._id, entryId: entry._id };
  for (const plan of plans) {
    if (plan.stage === DRAFT) continue;
    for (const [locale, data] of plan.laid) {
      await assertUnique(ctx, { ...unique, stage: plan.stage, locale, data });
    }
  }
  const conflicts: RestoreResult["conflicts"] = [];
  const draft = plans.find((plan) => plan.stage === DRAFT);
  if (!args.published && draft && stageExists("PUBLISHED")) {
    for (const [locale, data] of draft.laid) {
      const conflict = await uniqueConflict(ctx, { ...unique, stage: "PUBLISHED", locale, data });
      if (conflict) conflicts.push(conflict);
    }
  }

  const now = Date.now();
  for (const plan of plans) {
    for (const [locale, data] of plan.laid) {
      const slugOutputs =
        plan.stage === DRAFT
          ? trashed.find((doc) => doc.stage === DRAFT && doc.locale === locale)?.slugOutputs
          : undefined;
      await writeDocument(ctx, {
        entry,
        stage: plan.stage,
        locale,
        data,
        model,
        snapshot,
        userId,
        now,
        ...(plan.stage !== DRAFT && plan.publishedAt !== undefined
          ? { publishedAt: plan.publishedAt }
          : {}),
        ...(slugOutputs === undefined ? {} : { slugOutputs }),
      });
    }
  }
  for (const doc of trashed) await ctx.db.delete(doc._id);
  await ctx.db.delete(item._id);
  await ctx.db.patch(entry._id, {
    deletedAt: undefined,
    deletedBy: undefined,
    updatedBy: userId,
    updatedAt: now,
  });
  await audit(ctx, {
    projectId: entry.projectId,
    environmentId: entry.environmentId,
    actorId: userId,
    action: "entry.restore",
    targetType: "entry",
    targetId: entry._id,
    details: { stages, ...(droppedLocales.length > 0 ? { droppedLocales } : {}) },
  });
  // Change feed (lib/changes.ts).
  await recordRestore(ctx, { entry, model, stages });
  // To the APIs' consumers a restore is the entry appearing again in each stage.
  for (const stage of stages) {
    // Two-way references: the entries whose inverse fields show it again (lib/inverseRefs.ts).
    const affected = await pairedTargets(ctx, { snapshot, model, entryId: entry._id, stage });
    if (affected.length > 0) {
      await enqueuePurge(ctx, environment._id, affected.map(cacheTag.entry), "entry.restore");
    }
    await emitWebhookEvent(ctx, {
      environment,
      event: stage === DRAFT ? "entry.create" : "entry.publish",
      actorId: userId,
      entry: { id: entry._id, modelId: model.id, modelApiId: model.apiId, stage },
      ...(affected.length > 0 ? { affectedEntryIds: affected } : {}),
    });
  }
  return { conflicts, droppedLocales, stages };
}

/** Deletes a trashed entry for good: documents, versions, history and the entry itself. */
export async function purgeTrashed(
  ctx: MutationCtx,
  args: { entryId: Id<"entries">; userId: string; projectId: Id<"projects"> },
): Promise<void> {
  const entry = await ctx.db.get(args.entryId);
  if (!entry || entry.deletedAt === undefined) fail("NOT_FOUND", "The entry isn't in the trash");
  // Scheduling and releases let go of it (lib/publishing.ts).
  await forgetPurgedEntry(ctx, entry, args.userId);
  // Change feed (lib/changes.ts): recorded while the trash row still says which stages it left.
  await recordPurge(ctx, entry);
  await deleteEntryEverywhere(ctx, entry._id);
  await audit(ctx, {
    projectId: args.projectId,
    environmentId: entry.environmentId,
    actorId: args.userId,
    action: "entry.purge",
    targetType: "entry",
    targetId: entry._id,
    details: { modelId: entry.modelId },
  });
}
