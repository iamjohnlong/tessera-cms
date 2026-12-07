import { isDeepEqual, toApi } from "@tessera/core";
import { v } from "convex/values";
import { mutation, query } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { getDocument, NEUTRAL_LOCALE } from "./lib/entryStore";
import { DRAFT, modelById, PUBLISHED, updateDraft } from "./lib/entryWrites";
import { fail } from "./lib/errors";
import { EMPTY_GLOSSARY, type Glossary, glossaryV } from "./lib/glossary";
import { loadSnapshot } from "./lib/snapshot";

/**
 * Localization support: an entry's publish status per locale, copying values from the default
 * locale into the others, and the environment's glossary and brand voice that AI translation
 * follows (edited in Settings → Locales).
 */

const MAX_TERMS = 1000;
const MAX_VOICE_LENGTH = 4000;

/** A stored value that counts as no value: absent, null, "" or an empty list. */
const isEmptyValue = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === "" ||
  (Array.isArray(value) && value.length === 0);

export const localeStatusV = v.union(
  v.literal("published"),
  v.literal("changed"),
  v.literal("draft"),
  v.literal("missing"),
);

/**
 * Each configured locale's status for an entry: `missing` when the draft has no content in it,
 * `draft` when it was never published, `changed` when the draft differs from what's published
 * (its own values or the shared ones, which every publish carries), else `published`.
 * `translated` lists the localized fields (by apiId) the locale's draft has a value of its own
 * for; the others show a fallback locale's value.
 */
export const localeStatus = query({
  args: { entryId: v.id("entries") },
  returns: v.array(
    v.object({
      locale: v.string(),
      status: localeStatusV,
      publishedAt: v.union(v.number(), v.null()),
      translated: v.array(v.string()),
    }),
  ),
  handler: async (ctx, { entryId }) => {
    const entry = await ctx.db.get(entryId);
    if (!entry) return [];
    const environment = await ctx.db.get(entry.environmentId);
    if (!environment) return [];
    await requirePermission(ctx, environment.projectId, "content:read");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const fields = snapshot.models
      .find((model) => model.id === entry.modelId)
      ?.fields.filter((field) => field.localized);
    const docs = await ctx.db
      .query("entryDocuments")
      .withIndex("by_entry_stage_locale", (q) => q.eq("entryId", entryId))
      .collect();
    const docOf = (stage: string, locale: string) =>
      docs.find((doc) => doc.stage === stage && doc.locale === locale);
    const liveShared = docOf(PUBLISHED, NEUTRAL_LOCALE);
    const sharedChanged =
      liveShared !== undefined &&
      !isDeepEqual(docOf(DRAFT, NEUTRAL_LOCALE)?.data ?? {}, liveShared.data);
    return environment.locales.map(({ code }) => {
      const draft = docOf(DRAFT, code);
      const live = liveShared ? docOf(PUBLISHED, code) : undefined;
      const translated = (fields ?? [])
        .filter((field) => !isEmptyValue(draft?.data[field.id]))
        .map((field) => field.apiId);
      const base = { locale: code, publishedAt: live?.publishedAt ?? null, translated };
      if (!draft) return { ...base, status: "missing" as const };
      if (!live) return { ...base, status: "draft" as const };
      const changed = sharedChanged || !isDeepEqual(draft.data, live.data);
      return { ...base, status: changed ? ("changed" as const) : ("published" as const) };
    });
  },
});

/**
 * Copies the default locale's draft values of localized fields into other locales' drafts:
 * every other locale, or `locales`. `fill` writes only where a locale has no value of its own;
 * `overwrite` replaces what's there. Fields without a default-locale value are skipped. Each
 * locale is written through the regular draft update, so it's validated, indexed and recorded
 * in its history. Returns the fields (by apiId) written per locale.
 */
export const copyToLocales = mutation({
  args: {
    entryId: v.id("entries"),
    fieldApiIds: v.array(v.string()),
    mode: v.union(v.literal("fill"), v.literal("overwrite")),
    locales: v.optional(v.array(v.string())),
  },
  returns: v.array(v.object({ locale: v.string(), fields: v.array(v.string()) })),
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) fail("NOT_FOUND", "Entry not found");
    const environment = await ctx.db.get(entry.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "content:update");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = modelById(snapshot, entry.modelId);
    const fields = args.fieldApiIds.map((apiId) => {
      const field = model.fields.find((candidate) => candidate.apiId === apiId);
      if (!field) fail("NOT_FOUND", `${model.displayName} has no field "${apiId}"`);
      if (!field.localized) {
        fail(
          "VALIDATION_FAILED",
          `${field.displayName} isn't localized: it's shared by every locale`,
        );
      }
      return field;
    });
    const source = environment.defaultLocale;
    const targets =
      args.locales ??
      environment.locales.map((locale) => locale.code).filter((code) => code !== source);
    for (const code of targets) {
      if (code === source) fail("VALIDATION_FAILED", "Copy into locales other than the default");
      if (!environment.locales.some((locale) => locale.code === code)) {
        fail("VALIDATION_FAILED", `"${code}" isn't a locale here`);
      }
    }
    const sourceData = (await getDocument(ctx, entry._id, DRAFT, source))?.data ?? {};
    const values = toApi(model, snapshot, sourceData);
    const copied = fields.filter((field) => !isEmptyValue(sourceData[field.id]));

    const written: { locale: string; fields: string[] }[] = [];
    for (const locale of targets) {
      const own = (await getDocument(ctx, entry._id, DRAFT, locale))?.data ?? {};
      const chosen = copied.filter(
        (field) => args.mode === "overwrite" || isEmptyValue(own[field.id]),
      );
      if (chosen.length > 0) {
        await updateDraft(ctx, {
          entry,
          environment,
          userId,
          locale,
          data: Object.fromEntries(chosen.map((field) => [field.apiId, values[field.apiId]])),
        });
      }
      written.push({ locale, fields: chosen.map((field) => field.apiId) });
    }
    return written;
  },
});

/** The environment's glossary and brand voice; empty until someone saves one. */
export const glossary = query({
  args: { environmentId: v.id("environments") },
  returns: glossaryV,
  handler: async (ctx, { environmentId }): Promise<Glossary> => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    const row = await ctx.db
      .query("glossaries")
      .withIndex("by_environment", (q) => q.eq("environmentId", environmentId))
      .unique();
    if (!row) return EMPTY_GLOSSARY;
    return { voice: row.voice, terms: row.terms, doNotTranslate: row.doNotTranslate };
  },
});

/**
 * Replaces the glossary. Terms are trimmed and must be unique (ignoring case); translations
 * are for configured locales, and empty ones are dropped.
 */
export const saveGlossary = mutation({
  args: { environmentId: v.id("environments"), glossary: glossaryV },
  returns: v.null(),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "settings:write");
    const voice = args.glossary.voice.trim();
    if (voice.length > MAX_VOICE_LENGTH) {
      fail("VALIDATION_FAILED", `Keep the brand voice under ${MAX_VOICE_LENGTH} characters`);
    }
    const locales: Partial<Record<string, true>> = Object.fromEntries(
      environment.locales.map((locale) => [locale.code, true]),
    );
    const seen: Partial<Record<string, true>> = {};
    const terms = args.glossary.terms.map(({ term, translations }) => {
      const trimmed = term.trim();
      if (!trimmed) fail("VALIDATION_FAILED", "A glossary term can't be empty");
      const key = trimmed.toLowerCase();
      if (seen[key]) fail("VALIDATION_FAILED", `"${trimmed}" is in the glossary twice`);
      seen[key] = true;
      const kept: Record<string, string> = {};
      for (const [locale, text] of Object.entries(translations)) {
        if (!locales[locale]) fail("VALIDATION_FAILED", `"${locale}" isn't a locale here`);
        if (text.trim()) kept[locale] = text.trim();
      }
      return { term: trimmed, translations: kept };
    });
    if (terms.length > MAX_TERMS) {
      fail("VALIDATION_FAILED", `A glossary holds up to ${MAX_TERMS} terms`);
    }
    // Each term once, as first written.
    const listed: Partial<Record<string, true>> = {};
    const doNotTranslate = args.glossary.doNotTranslate
      .map((term) => term.trim())
      .filter((term) => {
        const key = term.toLowerCase();
        if (!term || listed[key]) return false;
        listed[key] = true;
        return true;
      });
    if (doNotTranslate.length > MAX_TERMS) {
      fail("VALIDATION_FAILED", `Keep up to ${MAX_TERMS} terms as written`);
    }
    const row = await ctx.db
      .query("glossaries")
      .withIndex("by_environment", (q) => q.eq("environmentId", environment._id))
      .unique();
    const value = { voice, terms, doNotTranslate, updatedBy: userId };
    if (row) await ctx.db.patch(row._id, value);
    else {
      await ctx.db.insert("glossaries", {
        projectId: environment.projectId,
        environmentId: environment._id,
        ...value,
      });
    }
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "glossary.update",
      targetType: "environment",
      targetId: environment._id,
      details: { terms: terms.length, doNotTranslate: doNotTranslate.length },
    });
    return null;
  },
});
