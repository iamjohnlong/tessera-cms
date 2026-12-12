import {
  type ApiData,
  type EntryIssue,
  type FieldDef,
  isInverseField,
  MAX_INVERSE_EDIT_ENTRIES,
  type ModelDef,
  pairOfInverse,
  pairsOfOwner,
  type ReferencePair,
  referencedEntryIds,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { ConvexError } from "convex/values";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { actorGuard } from "./contentRules";
import { getDocument, NEUTRAL_LOCALE } from "./entryStore";
import { updateDraft } from "./entryWrites";
import { fail, failValidation } from "./errors";
import { assertWritable } from "./freezes";
import { inverseOwners } from "./inverseRefs";
import { assertNotTrashed } from "./trash";
import { assertEditable } from "./workflows";

/**
 * Two-way references (MOD-06, docs/SCHEMA.md): writing from the inverse side. The owning field
 * stores the links, so an edit of an inverse field saves the drafts of the owning entries it
 * connects or disconnects, each through `updateDraft` (validation, content rules, freezes,
 * workflow locks, change feed, webhooks), all in the caller's mutation: one refusal undoes the
 * whole edit. One edit changes at most MAX_INVERSE_EDIT_ENTRIES entries.
 */

const DRAFT = "DRAFT";

/** What to do with one inverse field: replace its entries (`set`), or add and remove some. */
export interface InverseEdit {
  /** The inverse field's apiId. */
  field: string;
  set?: readonly string[] | undefined;
  connect?: readonly string[] | undefined;
  disconnect?: readonly string[] | undefined;
}

/**
 * Splits a write's `data` (by apiId) into the entry's own values and the values of its inverse
 * fields, as `set` edits: a list of ids, one id, or null for none.
 */
export function splitInverseInput(
  model: ModelDef,
  data: Record<string, unknown>,
): { own: Record<string, unknown>; edits: InverseEdit[] } {
  const inverse = model.fields.filter((field) => isInverseField(field) && field.apiId in data);
  if (inverse.length === 0) return { own: data, edits: [] };
  const own = { ...data };
  const edits: InverseEdit[] = [];
  for (const field of inverse) {
    const value = own[field.apiId];
    delete own[field.apiId];
    if (value === undefined) continue;
    const ids = value === null ? [] : Array.isArray(value) ? value : [value];
    if (ids.some((id) => typeof id !== "string") || (Array.isArray(value) && !field.list)) {
      failValidation([
        {
          path: field.apiId,
          code: "type",
          message: `${field.displayName} takes ${field.list ? "a list of entry ids" : "one entry id"}`,
        },
      ]);
    }
    edits.push({ field: field.apiId, set: ids as string[] });
  }
  return { own, edits };
}

/** The locale an owning entry's draft is saved in: `preferred` when it has it, else its own. */
async function draftLocaleOf(
  ctx: MutationCtx,
  entry: Doc<"entries">,
  environment: Doc<"environments">,
  preferred: string,
): Promise<string> {
  const docs = await ctx.db
    .query("entryDocuments")
    .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entry._id).eq("stage", DRAFT))
    .collect();
  const locales = docs.map((doc) => doc.locale).filter((locale) => locale !== NEUTRAL_LOCALE);
  for (const locale of [preferred, environment.defaultLocale]) {
    if (locales.includes(locale)) return locale;
  }
  return locales[0] ?? environment.defaultLocale;
}

/**
 * Applies `edits` to the inverse fields of `entry`: saves every owning entry they connect or
 * disconnect. Returns the ids of the entries it saved. Fails, before or while saving (the
 * mutation then writes nothing), when an edit names more than MAX_INVERSE_EDIT_ENTRIES entries,
 * an entry that isn't of the owning model, or an entry whose draft can't be saved as `userId`.
 */
export async function editInverseFields(
  ctx: MutationCtx,
  args: {
    entry: Doc<"entries">;
    environment: Doc<"environments">;
    userId: string;
    snapshot: SchemaSnapshot;
    model: ModelDef;
    locale: string;
    edits: readonly InverseEdit[];
  },
): Promise<Id<"entries">[]> {
  const { entry, environment, userId, snapshot, model } = args;
  if (args.edits.length === 0) return [];
  // The entry being edited: its own trash, freeze and workflow state apply, as for any edit.
  assertNotTrashed(entry);
  await assertWritable(ctx, {
    environment,
    modelId: entry.modelId,
    action: "edit",
    userId,
    entryId: entry._id,
  });
  await assertEditable(ctx, { entry, environment, locale: args.locale });
  const guard = await actorGuard(ctx, environment, userId, snapshot);

  /** The saves, per owning entry: the owning field and whether it gains or loses the entry. */
  const plan = new Map<string, { pair: ReferencePair; field: FieldDef; link: boolean }>();
  for (const edit of args.edits) {
    const field = model.fields.find((candidate) => candidate.apiId === edit.field);
    const pair = field ? pairOfInverse(snapshot, model, field) : null;
    if (!field || !pair) {
      fail("VALIDATION_FAILED", `"${model.apiId}" has no inverse field "${edit.field}"`);
    }
    const access = guard.fields(model.id)[field.apiId];
    if (access) {
      fail(
        "FORBIDDEN",
        `Your role can't change ${field.displayName}: it's ${access === "hidden" ? "hidden" : "read-only"} for you`,
        { field: field.apiId, access },
      );
    }
    const invalid = (message: string): never =>
      failValidation([{ path: field.apiId, code: "type", message }]);
    const current = await inverseOwners(ctx, { entryId: entry._id, stage: DRAFT, pair });
    if (current.more) {
      invalid(
        `${field.displayName} holds too many entries to change from here; edit ${pair.owner.displayName} on the ${pair.ownerModel.displayName} entries`,
      );
    }
    const linked = new Set<string>(current.ids);
    const connect = [...new Set(edit.set ?? edit.connect ?? [])].filter((id) => !linked.has(id));
    const wanted = new Set(edit.set ?? []);
    const disconnect = edit.set
      ? current.ids.filter((id) => !wanted.has(id))
      : [...new Set(edit.disconnect ?? [])].filter((id) => linked.has(id));
    if (!field.list) {
      const after = linked.size - disconnect.length + connect.length;
      if (connect.length > 1 || (edit.set && edit.set.length > 1)) {
        invalid(`${field.displayName} takes one entry`);
      }
      // A single inverse field holds one entry: connecting another replaces the ones before.
      if (connect.length === 1 && after > 1) {
        disconnect.push(...current.ids.filter((id) => !disconnect.includes(id)));
      }
    }
    // Disconnects first, so a single inverse field is free before its new entry links to it.
    for (const id of disconnect) plan.set(`${id}|${field.id}`, { pair, field, link: false });
    for (const id of connect) plan.set(`${id}|${field.id}`, { pair, field, link: true });
  }
  const owners = new Set([...plan.keys()].map((key) => key.split("|")[0]));
  if (owners.size > MAX_INVERSE_EDIT_ENTRIES) {
    fail(
      "VALIDATION_FAILED",
      `This edit would change ${owners.size} entries; one edit can change at most ${MAX_INVERSE_EDIT_ENTRIES}. Make it in smaller steps`,
      { limit: MAX_INVERSE_EDIT_ENTRIES, entries: owners.size },
    );
  }

  const saved: Id<"entries">[] = [];
  for (const [key, { pair, field, link }] of plan) {
    const id = key.split("|")[0] ?? "";
    const ownerId = ctx.db.normalizeId("entries", id);
    const owner = ownerId ? await ctx.db.get(ownerId) : null;
    if (
      !owner ||
      owner.deletedAt !== undefined ||
      owner.environmentId !== environment._id ||
      owner.modelId !== pair.ownerModel.id
    ) {
      failValidation([
        {
          path: field.apiId,
          code: "type",
          message: `${field.displayName} takes existing ${pair.ownerModel.displayName} entries`,
        },
      ]);
    }
    const neutral = await getDocument(ctx, owner._id, DRAFT, NEUTRAL_LOCALE);
    const held = referencedEntryIds(pair.owner, neutral?.data[pair.owner.id]);
    const next = link
      ? pair.owner.list
        ? [...held.filter((other) => other !== entry._id), entry._id]
        : entry._id
      : pair.owner.list
        ? held.filter((other) => other !== entry._id)
        : null;
    try {
      await updateDraft(ctx, {
        entry: owner,
        environment,
        userId,
        locale: await draftLocaleOf(ctx, owner, environment, args.locale),
        data: { [pair.owner.apiId]: next },
      });
    } catch (error) {
      throw ownerError(error, { owner, pair, field });
    }
    saved.push(owner._id);
  }
  return saved;
}

/**
 * A refusal to save an owning entry, told from the inverse side: which entry refused, with its
 * validation errors on the inverse field.
 */
function ownerError(
  error: unknown,
  at: { owner: Doc<"entries">; pair: ReferencePair; field: FieldDef },
): unknown {
  if (!(error instanceof ConvexError)) return error;
  const data = error.data as { code?: string; message?: string; details?: Record<string, unknown> };
  if (typeof data?.code !== "string" || typeof data.message !== "string") return error;
  const message = `${at.pair.ownerModel.displayName} ${at.owner._id} can't be saved: ${data.message}`;
  const errors = Array.isArray(data.details?.errors)
    ? [{ path: at.field.apiId, code: "type", message }]
    : undefined;
  return new ConvexError({
    code: data.code,
    message,
    details: {
      ...data.details,
      ...(errors ? { errors } : {}),
      entryId: at.owner._id,
      field: at.field.apiId,
    },
  });
}

/**
 * The owning side's part of a single inverse field: an entry whose inverse field takes one
 * entry can't be given a second. Checks the references `data` adds over `before` (both by
 * apiId) in the model's paired fields; `entryId` is the entry saved, null when it's new.
 */
export async function inverseCardinalityIssues(
  ctx: MutationCtx,
  args: {
    snapshot: SchemaSnapshot;
    model: ModelDef;
    entryId: Id<"entries"> | null;
    data: ApiData;
    before?: ApiData | undefined;
  },
): Promise<EntryIssue[]> {
  const { snapshot, model, entryId } = args;
  const issues: EntryIssue[] = [];
  for (const field of model.fields) {
    if (field.type !== "reference" || field.config?.inverseOf || !(field.apiId in args.data)) {
      continue;
    }
    const pairs = pairsOfOwner(snapshot, model.id, field.id).filter((pair) => !pair.inverse.list);
    if (pairs.length === 0) continue;
    const was = referencedEntryIds(field, args.before?.[field.apiId]);
    for (const [index, id] of referencedEntryIds(field, args.data[field.apiId]).entries()) {
      if (was.includes(id)) continue;
      const targetId = ctx.db.normalizeId("entries", id);
      const target = targetId ? await ctx.db.get(targetId) : null;
      const pair = pairs.find((candidate) => candidate.inverseModel.id === target?.modelId);
      if (!targetId || !pair) continue;
      const { ids } = await inverseOwners(ctx, { entryId: targetId, stage: DRAFT, pair, limit: 2 });
      if (!ids.some((other) => other !== entryId)) continue;
      issues.push({
        path: field.list ? `${field.apiId}[${index}]` : field.apiId,
        code: "cardinality",
        message: `${field.displayName}: this ${pair.inverseModel.displayName} already has its ${pair.inverse.displayName}, and takes one. Remove it there first`,
      });
    }
  }
  return issues;
}
