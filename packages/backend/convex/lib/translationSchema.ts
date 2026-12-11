import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Translation files, the translation memory and translation connectors (L10N-08,
 * docs/TRANSLATION-FILES.md), and per-locale workflow states (L10N-07, docs/WORKFLOWS.md):
 * validators and tables, kept apart from the server code so schema.ts can import them.
 */

/** The file formats (core `TRANSLATION_FORMATS`). */
export const translationFormatV = v.union(
  v.literal("xliff2"),
  v.literal("xliff12"),
  v.literal("csv"),
);

/** Which entries a translation export covers. */
export const translationSelectionV = v.union(
  v.object({ kind: v.literal("entries"), entryIds: v.array(v.id("entries")) }),
  v.object({
    kind: v.literal("model"),
    modelApiId: v.string(),
    /** A saved view of the model (contentViews): only entries its filters match. */
    viewId: v.optional(v.id("contentViews")),
  }),
  v.object({ kind: v.literal("release"), releaseId: v.id("releases") }),
);
export type TranslationSelection = Infer<typeof translationSelectionV>;

/** Where a remembered translation came from. */
export const memoryOriginV = v.union(v.literal("import"), v.literal("approved"));

/** A translation provider: the AI model, DeepL, Google, or a webhook connector by id. */
export const translationProviderV = v.union(
  v.object({ kind: v.literal("ai") }),
  v.object({ kind: v.literal("deepl") }),
  v.object({ kind: v.literal("google") }),
  v.object({ kind: v.literal("webhook"), connectorId: v.id("translationConnectors") }),
);
export type TranslationProviderRef = Infer<typeof translationProviderV>;

export const translationTables = {
  /**
   * The project's translation memory: approved segment pairs (from imported translation files
   * and accepted translations). `sourceKey` is the hash of the source in memory form (core
   * `memoryForm`: text with `{1}…{/1}` codes numbered in order), so equal text with equal
   * formatting matches anywhere. One row per (source, locales); the latest translation wins.
   */
  translationMemory: defineTable({
    projectId: v.id("projects"),
    sourceLocale: v.string(),
    targetLocale: v.string(),
    sourceKey: v.string(),
    source: v.string(),
    target: v.string(),
    origin: memoryOriginV,
    updatedBy: v.string(),
    updatedAt: v.number(),
    /**
     * Where the latest translation came from: the model and top-level field (and entry, when
     * known). Restricted roles see only rows whose model and field they may read; rows without
     * them (remembered before these were recorded) only roles without content rules or field
     * access limits see.
     */
    modelId: v.optional(v.string()),
    fieldId: v.optional(v.string()),
    entryId: v.optional(v.id("entries")),
  })
    .index("by_key", ["projectId", "sourceLocale", "targetLocale", "sourceKey"])
    .index("by_project", ["projectId", "updatedAt"]),

  /**
   * Webhook translation connectors of a project: Tessera POSTs segments to `url`, signed with
   * `secret` (`Tessera-Signature`, as webhooks are), and reads the translations from the
   * response. DeepL and Google are built in and configured by deployment variables.
   */
  translationConnectors: defineTable({
    projectId: v.id("projects"),
    name: v.string(),
    url: v.string(),
    /** Signs requests; shown to admins so the receiver can verify them. */
    secret: v.string(),
    createdBy: v.string(),
  }).index("by_project", ["projectId"]),

  /**
   * Per-locale workflows (L10N-07): an entry's step in one locale, for workflows that track
   * locales separately. Absent: the entry's shared step (`entries.workflowStepId`), else the
   * locale's first step.
   */
  entryLocaleSteps: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    entryId: v.id("entries"),
    locale: v.string(),
    stepId: v.string(),
  })
    .index("by_entry_locale", ["entryId", "locale"])
    .index("by_env_step", ["environmentId", "stepId"]),
};
