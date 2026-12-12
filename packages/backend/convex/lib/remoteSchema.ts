import { remoteRequestV } from "@tessera-cms/core";
import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Tables of remote content (FED-01..03, docs/REMOTE-CONTENT.md): an environment's remote
 * sources, the cache of their responses and their debug log. `schema.ts` spreads them in.
 */

export const remoteSourceKindV = v.union(v.literal("rest"), v.literal("graphql"));
export type RemoteSourceKind = Infer<typeof remoteSourceKindV>;

/** A header sent with every request; `{{secrets.<name>}}` in the value reads a secret. */
export const remoteHeaderV = v.object({ name: v.string(), value: v.string() });

/** OAuth 2.0 client credentials (commercetools): a bearer token fetched before requests. */
export const remoteAuthV = v.object({
  kind: v.literal("clientCredentials"),
  tokenUrl: v.string(),
  clientId: v.string(),
  /** The name of the secret that holds the client secret. */
  clientSecret: v.string(),
  scope: v.optional(v.string()),
});

export const remoteArgTypeV = v.union(
  v.literal("String"),
  v.literal("Int"),
  v.literal("Float"),
  v.literal("Boolean"),
  v.literal("ID"),
);

/** A top-level remote field (FED-02): a Query field that passes through to the source. */
export const remoteRootFieldV = v.object({
  /** The Query field's name, e.g. `shopifyProducts`. */
  name: v.string(),
  description: v.optional(v.string()),
  args: v.array(v.object({ name: v.string(), type: remoteArgTypeV, required: v.boolean() })),
  /** One of the source's SDL types (without its prefix). */
  returnType: v.string(),
  list: v.boolean(),
  /** Templated with `{{args.<name>}}`. */
  request: remoteRequestV,
});
export type RemoteRootField = Infer<typeof remoteRootFieldV>;

/** How the Studio's picker and the API find records of one type (FT-21 external references). */
export const remoteExternalTypeV = v.object({
  /** One of the source's SDL types (without its prefix). */
  type: v.string(),
  /** Records matching `{{query}}` (the picker's search text): a list of records. */
  search: remoteRequestV,
  /** One record by `{{id}}`. */
  lookup: remoteRequestV,
  /** Paths in a record (dot paths) to its id, title and image URL. */
  idPath: v.string(),
  titlePath: v.string(),
  imagePath: v.optional(v.string()),
});
export type RemoteExternalType = Infer<typeof remoteExternalTypeV>;

/** The settings of a source the Studio edits (secrets go separately, write-only). */
export const remoteSourceSettingsV = {
  name: v.string(),
  kind: remoteSourceKindV,
  /** REST: the base URL paths are appended to. GraphQL: the endpoint. */
  url: v.string(),
  headers: v.array(remoteHeaderV),
  auth: v.optional(remoteAuthV),
  /** Prefix of the source's types in the Content API (`Shopify` → `ShopifyProduct`). */
  typePrefix: v.string(),
  /** The source's types, in GraphQL SDL. */
  sdl: v.string(),
  rootFields: v.array(remoteRootFieldV),
  externalTypes: v.array(remoteExternalTypeV),
  /** Log requests and responses (secrets redacted) for the Studio's debug panel. */
  debug: v.boolean(),
  timeoutMs: v.number(),
  /** How long a response is reused; 0 turns caching off. */
  cacheTtlSeconds: v.number(),
  /** How long past its TTL a cached response is served when the source fails. */
  staleIfErrorSeconds: v.number(),
  /** Requests per minute to the source; 0 turns the limit off. */
  rateLimitPerMinute: v.number(),
};

export const remoteTables = {
  remoteSources: defineTable({
    projectId: v.id("projects"),
    environmentId: v.id("environments"),
    /** Stable id (`rsc_…`) that fields reference; kept when an environment is cloned. */
    sourceId: v.string(),
    /** The preset it was created from (`shopify`, `commercetools`, `stripe`), if any. */
    preset: v.optional(v.string()),
    ...remoteSourceSettingsV,
    /** Secrets sealed with TESSERA_ENCRYPTION_KEY (lib/secrets.ts); never sent to clients. */
    secrets: v.array(v.object({ name: v.string(), sealed: v.string(), hint: v.string() })),
    /** The OAuth access token of `auth`, sealed, while it's valid. */
    accessToken: v.optional(v.object({ sealed: v.string(), expiresAt: v.number() })),
    updatedAt: v.number(),
    updatedBy: v.string(),
  })
    .index("by_env", ["environmentId"])
    .index("by_env_sourceId", ["environmentId", "sourceId"]),

  /** Cached responses per (source, request): fresh until `expiresAt`, then stale-if-error. */
  remoteCache: defineTable({
    sourceRowId: v.id("remoteSources"),
    /** SHA-256 of the request (method, URL, body). */
    key: v.string(),
    /** The response's JSON text. */
    body: v.string(),
    fetchedAt: v.number(),
    expiresAt: v.number(),
  })
    .index("by_source_key", ["sourceRowId", "key"])
    .index("by_expiresAt", ["expiresAt"]),

  /** Requests of sources in debug mode, newest kept (secrets redacted). */
  remoteDebugLogs: defineTable({
    sourceRowId: v.id("remoteSources"),
    /** What asked: `graphql`, `rest`, `test`, `search`, `preview`, `introspect`. */
    origin: v.string(),
    method: v.string(),
    url: v.string(),
    requestHeaders: v.array(remoteHeaderV),
    requestBody: v.optional(v.string()),
    outcome: v.union(
      v.literal("ok"),
      v.literal("error"),
      v.literal("cached"),
      v.literal("stale"),
      v.literal("rateLimited"),
    ),
    status: v.optional(v.number()),
    responseBody: v.optional(v.string()),
    error: v.optional(v.string()),
    durationMs: v.number(),
  }).index("by_source", ["sourceRowId"]),
};
