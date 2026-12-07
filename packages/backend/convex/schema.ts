import {
  assetKindV,
  enumerationValueV,
  fieldDefV,
  fieldGroupDefV,
  focalPointV,
  modelKindV,
  schemaOpV,
  viewConfigV,
} from "@tessera/core";
import { defineSchema, defineTable } from "convex/server";
import { v } from "convex/values";
import { glossaryTermV } from "./lib/glossary";

/**
 * One fixed schema for every project. User-defined models are data (`models`), and content
 * lives in `entryDocuments`, keyed by stable field ids. Indexes can only change with a deploy,
 * so `fieldIndex` gives filtering and sorting on any filterable field.
 */
export default defineSchema({
  /** Convex Auth stores credentials in its components; this row is the app's user. */
  users: defineTable({}),

  /**
   * The sign-in methods a user has used (one row per method and provider account), written on
   * every sign-in. Backs the Account page and email-based account linking (docs/AUTH.md).
   * `email` is set only when the provider attested it as verified, lowercased.
   */
  authIdentities: defineTable({
    userId: v.string(),
    method: v.string(),
    accountId: v.optional(v.string()),
    email: v.optional(v.string()),
    label: v.optional(v.string()),
    lastSignInAt: v.number(),
  })
    .index("by_user_method", ["userId", "method"])
    .index("by_email", ["email"]),

  instanceMembers: defineTable({
    userId: v.string(),
    role: v.union(v.literal("owner"), v.literal("admin"), v.literal("member")),
  }).index("by_user", ["userId"]),

  projects: defineTable({
    slug: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    createdBy: v.string(),
  }).index("by_slug", ["slug"]),

  roles: defineTable({
    projectId: v.id("projects"),
    key: v.string(),
    name: v.string(),
    system: v.boolean(),
    permissions: v.array(v.string()),
  }).index("by_project_key", ["projectId", "key"]),

  projectMembers: defineTable({
    projectId: v.id("projects"),
    userId: v.string(),
    roleId: v.id("roles"),
  })
    .index("by_project_user", ["projectId", "userId"])
    .index("by_user", ["userId"]),

  /** Single-use links that make whoever opens them, signed in, a member with `roleId`. */
  invitations: defineTable({
    projectId: v.id("projects"),
    roleId: v.id("roles"),
    /** Who the link is for, as the inviter wrote it; nothing checks it on acceptance. */
    email: v.optional(v.string()),
    /** SHA-256 of the link's secret; the secret itself is shown once. */
    hash: v.string(),
    invitedBy: v.string(),
    expiresAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_hash", ["hash"])
    .index("by_expiresAt", ["expiresAt"]),

  environments: defineTable({
    projectId: v.id("projects"),
    apiId: v.string(),
    displayName: v.string(),
    isPrimary: v.boolean(),
    schemaVersion: v.number(),
    defaultLocale: v.string(),
    locales: v.array(
      v.object({ code: v.string(), displayName: v.string(), fallbacks: v.array(v.string()) }),
    ),
    stages: v.array(
      v.object({
        apiId: v.string(),
        displayName: v.string(),
        color: v.string(),
        system: v.boolean(),
      }),
    ),
  }).index("by_project_apiId", ["projectId", "apiId"]),

  models: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** Stable model id (`mdl_…`), the `id` of the core ModelDef. */
    modelId: v.string(),
    apiId: v.string(),
    pluralApiId: v.string(),
    displayName: v.string(),
    description: v.optional(v.string()),
    kind: modelKindV,
    fields: v.array(fieldDefV),
    titleFieldId: v.optional(v.string()),
    groups: v.optional(v.array(fieldGroupDefV)),
  })
    .index("by_env_modelId", ["environmentId", "modelId"])
    .index("by_env_apiId", ["environmentId", "apiId"]),

  enumerations: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** Stable enumeration id (`enm_…`). */
    enumId: v.string(),
    apiId: v.string(),
    displayName: v.string(),
    values: v.array(enumerationValueV),
  })
    .index("by_env_enumId", ["environmentId", "enumId"])
    .index("by_env_apiId", ["environmentId", "apiId"]),

  schemaChangesets: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    title: v.string(),
    source: v.union(v.literal("ui"), v.literal("code"), v.literal("agent")),
    status: v.union(v.literal("draft"), v.literal("applied"), v.literal("discarded")),
    ops: v.array(schemaOpV),
    baseSchemaVersion: v.number(),
    destructive: v.boolean(),
    createdBy: v.string(),
    appliedBy: v.optional(v.string()),
    appliedAt: v.optional(v.number()),
  }).index("by_env_status", ["environmentId", "status"]),

  entries: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    modelId: v.string(),
    createdBy: v.string(),
    updatedBy: v.string(),
    updatedAt: v.number(),
    revision: v.number(),
    firstPublishedAt: v.optional(v.number()),
  }).index("by_env_model", ["environmentId", "modelId"]),

  /**
   * One document per (entry, stage, locale). Locale `"*"` holds the non-localized fields; an
   * entry exists in a stage exactly when its `"*"` document exists there.
   */
  entryDocuments: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    modelId: v.string(),
    entryId: v.id("entries"),
    stage: v.string(),
    locale: v.string(),
    data: v.record(v.string(), v.any()),
    searchText: v.string(),
    updatedAt: v.number(),
    updatedBy: v.string(),
    publishedAt: v.optional(v.number()),
  })
    .index("by_entry_stage_locale", ["entryId", "stage", "locale"])
    .index("by_list", ["environmentId", "modelId", "stage", "locale", "updatedAt"])
    .index("by_env_locale", ["environmentId", "locale"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["environmentId", "modelId", "stage", "locale"],
    }),

  /** One immutable row per published document per revision. */
  entryVersions: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    entryId: v.id("entries"),
    revision: v.number(),
    stage: v.string(),
    locale: v.string(),
    data: v.record(v.string(), v.any()),
    createdBy: v.string(),
  }).index("by_entry_revision", ["entryId", "revision"]),

  /**
   * Draft history: what an author's draft held, one row per author per 5 minutes of editing
   * (later saves in the window update the row). `data` is stored data, by field id.
   */
  draftHistory: defineTable({
    entryId: v.id("entries"),
    locale: v.string(),
    data: v.record(v.string(), v.any()),
    createdBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_entry", ["entryId"])
    .index("by_entry_author", ["entryId", "createdBy"]),

  /**
   * Who has an entry open: one row per editor session, refreshed while it stays open, with the
   * field it has focus in. Rows older than a few heartbeats count as gone.
   */
  presence: defineTable({
    entryId: v.id("entries"),
    userId: v.string(),
    session: v.string(),
    field: v.optional(v.string()),
    lastSeen: v.number(),
  })
    .index("by_entry", ["entryId", "lastSeen"])
    .index("by_session", ["session"])
    .index("by_lastSeen", ["lastSeen"]),

  /** Comments on an entry or one of its fields (by apiId); replies point at their thread. */
  comments: defineTable({
    projectId: v.id("projects"),
    entryId: v.id("entries"),
    field: v.optional(v.string()),
    parentId: v.optional(v.id("comments")),
    body: v.string(),
    authorId: v.string(),
    mentions: v.array(v.string()),
    resolvedAt: v.optional(v.number()),
    resolvedBy: v.optional(v.string()),
  })
    .index("by_entry", ["entryId"])
    .index("by_parent", ["parentId"]),

  /** In-app notifications: someone mentioned you, or replied in a thread you're in. */
  notifications: defineTable({
    userId: v.string(),
    projectId: v.id("projects"),
    kind: v.union(v.literal("mention"), v.literal("reply")),
    entryId: v.id("entries"),
    commentId: v.id("comments"),
    actorId: v.string(),
    readAt: v.optional(v.number()),
  })
    .index("by_user", ["userId"])
    .index("by_user_unread", ["userId", "readAt"])
    .index("by_comment", ["commentId"])
    .index("by_entry", ["entryId"]),

  /**
   * A member's Copilot conversation in an environment: its Agent thread, the turn being answered
   * (the prompt message), and the page tools the Studio offers it.
   */
  copilotThreads: defineTable({
    userId: v.string(),
    environmentId: v.id("environments"),
    threadId: v.string(),
    status: v.union(v.literal("idle"), v.literal("thinking"), v.literal("waitingForPage")),
    promptMessageId: v.optional(v.string()),
    error: v.optional(v.string()),
    pageTools: v.array(
      v.object({ name: v.string(), description: v.string(), inputSchema: v.any() }),
    ),
  }).index("by_user_environment", ["userId", "environmentId"]),

  /** Entries a member starred, for the command menu. */
  favorites: defineTable({
    userId: v.string(),
    environmentId: v.id("environments"),
    entryId: v.id("entries"),
  })
    .index("by_user_environment", ["userId", "environmentId"])
    .index("by_user_entry", ["userId", "entryId"])
    .index("by_entry", ["entryId"]),

  /** One row per (document, filterable field, value); list fields give one row per element. */
  fieldIndex: defineTable({
    environmentId: v.id("environments"),
    modelId: v.string(),
    stage: v.string(),
    locale: v.string(),
    fieldId: v.string(),
    value: v.union(v.string(), v.number(), v.boolean(), v.null()),
    entryId: v.id("entries"),
  })
    .index("by_value", ["environmentId", "modelId", "stage", "locale", "fieldId", "value"])
    .index("by_entry", ["entryId", "stage", "locale"]),

  entryReferences: defineTable({
    environmentId: v.id("environments"),
    stage: v.string(),
    locale: v.string(),
    fromEntryId: v.id("entries"),
    fromModelId: v.string(),
    fieldId: v.string(),
    toEntryId: v.id("entries"),
    position: v.number(),
  })
    .index("by_from", ["fromEntryId", "stage", "locale"])
    .index("by_to", ["toEntryId", "stage"]),

  auditLog: defineTable({
    projectId: v.id("projects"),
    environmentId: v.optional(v.id("environments")),
    actorId: v.string(),
    action: v.string(),
    targetType: v.string(),
    targetId: v.string(),
    details: v.optional(v.any()),
  })
    .index("by_project", ["projectId"])
    .index("by_project_action", ["projectId", "action"])
    .index("by_project_actor", ["projectId", "actorId"])
    .index("by_project_target", ["projectId", "targetType"]),

  /**
   * Public (tokenless) Content API access of an environment: the models anyone may read, and in
   * which stages. One row per environment; no row means nothing is public.
   */
  publicAccess: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** By stable model id. */
    models: v.array(v.object({ modelId: v.string(), stages: v.array(v.string()) })),
    updatedBy: v.string(),
  }).index("by_env", ["environmentId"]),

  /**
   * Content API tokens. Only a SHA-256 hash of the secret is stored; `prefix` (shown in the
   * Studio) finds the row. A token reads one environment, in the stages it lists.
   */
  apiTokens: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    name: v.string(),
    prefix: v.string(),
    hash: v.string(),
    permissions: v.array(v.string()),
    stages: v.array(v.string()),
    expiresAt: v.optional(v.number()),
    lastUsedAt: v.optional(v.number()),
    createdBy: v.string(),
    /**
     * Preview tokens read drafts for a frontend's preview mode: `studioPreview` tokens back the
     * Studio's side-by-side preview, `previewLink` tokens are shared links. Both expire. Absent
     * on API tokens.
     */
    kind: v.optional(v.union(v.literal("studioPreview"), v.literal("previewLink"))),
    /** The stage GraphQL reads when a query doesn't pass `stage`; PUBLISHED when absent. */
    defaultStage: v.optional(v.string()),
  })
    .index("by_prefix", ["prefix"])
    .index("by_project", ["projectId"])
    .index("by_kind_expiry", ["kind", "expiresAt"]),

  /** Where a frontend shows a model's entries; see `@tessera/core` previewUrl. */
  previewUrls: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    modelId: v.string(),
    name: v.string(),
    template: v.string(),
  }).index("by_env_model", ["environmentId", "modelId"]),

  /**
   * Uploaded files of an environment, kept in Convex file storage. Assets aren't staged: an
   * asset is readable as soon as it's uploaded. `alt` and `title` are per locale code.
   */
  assets: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    storageId: v.id("_storage"),
    fileName: v.string(),
    mimeType: v.string(),
    kind: assetKindV,
    size: v.number(),
    /** Base64 SHA-256 of the file, from storage; finds duplicate uploads. */
    sha256: v.string(),
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    /** A tiny blurred preview as a data URL, shown while the image loads. */
    lqip: v.optional(v.string()),
    dominantColor: v.optional(v.string()),
    focalPoint: v.optional(focalPointV),
    alt: v.record(v.string(), v.string()),
    title: v.record(v.string(), v.string()),
    /** File name, titles and alt texts, for the library's search. */
    searchText: v.string(),
    createdBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_env", ["environmentId"])
    .index("by_env_kind", ["environmentId", "kind"])
    .index("by_env_sha", ["environmentId", "sha256"])
    .searchIndex("search_text", {
      searchField: "searchText",
      filterFields: ["environmentId", "kind"],
    }),

  /** Where to send events of an environment, and which. Empty filters match everything. */
  webhooks: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    name: v.string(),
    url: v.string(),
    /** Signs requests; shown to admins so receivers can verify them. */
    secret: v.string(),
    enabled: v.boolean(),
    events: v.array(v.string()),
    /** Entry events only fire for these models (by stable id); empty: every model. */
    modelIds: v.array(v.string()),
    /** Entry events only fire for these stages; empty: every stage. */
    stages: v.array(v.string()),
    /** Whether entry events carry the entry's data. */
    includePayload: v.boolean(),
    createdBy: v.string(),
  }).index("by_env", ["environmentId"]),

  /** One event sent to one webhook, with its attempts so far. */
  webhookDeliveries: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    webhookId: v.id("webhooks"),
    event: v.string(),
    /** The request body, JSON text, sent unchanged on every attempt and redelivery. */
    body: v.string(),
    status: v.union(
      v.literal("pending"),
      v.literal("retrying"),
      v.literal("succeeded"),
      v.literal("failed"),
    ),
    attempts: v.number(),
    nextAttemptAt: v.optional(v.number()),
    lastAttemptAt: v.optional(v.number()),
    responseStatus: v.optional(v.number()),
    /** The first part of the response body, or why the request failed. */
    responseText: v.optional(v.string()),
    durationMs: v.optional(v.number()),
  }).index("by_webhook", ["webhookId"]),

  /** Ready-made blocks: a component's data saved under a name, offered when adding blocks. */
  componentPresets: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** The component model's stable id. */
    componentId: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    /** An image asset showing what the block looks like. */
    imageAssetId: v.optional(v.id("assets")),
    /** The block's data, keyed by field id like stored entries. */
    data: v.record(v.string(), v.any()),
    createdBy: v.string(),
  }).index("by_env_component", ["environmentId", "componentId"]),

  /** An environment's translation glossary and brand voice, used by AI translation. */
  glossaries: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    voice: v.string(),
    terms: v.array(glossaryTermV),
    doNotTranslate: v.array(v.string()),
    updatedBy: v.string(),
  }).index("by_environment", ["environmentId"]),

  /** Saved entry table views of a model: columns, filters and sort, personal or shared. */
  contentViews: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** The model's stable id. */
    modelId: v.string(),
    name: v.string(),
    /** Views with the same group are listed together under its name. */
    group: v.optional(v.string()),
    /** Shared views are listed for everyone; personal ones only for their owner. */
    shared: v.boolean(),
    ownerId: v.string(),
    config: viewConfigV,
  }).index("by_env_model", ["environmentId", "modelId"]),

  /**
   * What imports made of a bundle's entries and assets: the source's id (within the bundle's
   * `source`) and the row it became here, so importing the same bundle again resumes.
   */
  importMappings: defineTable({
    environmentId: v.id("environments"),
    source: v.string(),
    kind: v.union(v.literal("entry"), v.literal("asset")),
    sourceId: v.string(),
    targetId: v.string(),
    /** Entries: whether the second pass (links, publishing) is done. */
    linked: v.optional(v.boolean()),
  }).index("by_source", ["environmentId", "source", "kind", "sourceId"]),
});
