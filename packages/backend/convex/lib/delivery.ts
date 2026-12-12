import type { SchemaSnapshot } from "@tessera-cms/core";
import { type Infer, v } from "convex/values";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx, QueryCtx } from "../_generated/server";
import { containsSignedAssetUrl } from "./assetUrls";
import type { PurgeResult } from "./deliverySchema";
import type { EntryView } from "./entryView";
import { type Outbound, safeFetch } from "./remoteFetch";
import { openSecret } from "./secrets";

/**
 * CDN caching of the Content API (CDN-01..03, docs/CACHING.md).
 *
 * Reads say how shared caches may keep them (`Cache-Control`), carry a strong `ETag` and list
 * their surrogate keys (`Surrogate-Key`, `Cache-Tag`):
 * - `p:<projectId>` and `e:<environmentId>` on every cacheable read;
 * - `entry:<id>` for every entry the read loaded, referenced entries included;
 * - `m:<modelId>` for lists, and for a single-entry read that found nothing (publishing an
 *   entry must refresh both), so editing one entry doesn't flush every list (CDN-03);
 * - `assets:<environmentId>` for asset lists, `t:<tokenId>` for token reads cached at the edge.
 *
 * Content changes queue purges of those keys (`enqueuePurge`), sent by `convex/delivery.ts` to
 * the environment's edge Worker and/or Cloudflare's purge-by-tag API, with retries.
 */

export const DELIVERY_DEFAULTS = {
  enabled: true,
  sMaxAge: 60,
  staleWhileRevalidate: 300,
  staleIfError: 86_400,
  cacheTokenReads: false,
} as const;

/** Upper bounds of the delivery settings, in seconds. */
export const MAX_S_MAXAGE = 31_536_000;
export const MAX_STALE = 31_536_000;

export interface DeliveryConfig {
  enabled: boolean;
  sMaxAge: number;
  staleWhileRevalidate: number;
  staleIfError: number;
  cacheTokenReads: boolean;
}

/** The stage reads are never cached from: drafts change on every keystroke. */
const DRAFT = "DRAFT";

export const cacheTag = {
  project: (id: string) => `p:${id}`,
  environment: (id: string) => `e:${id}`,
  model: (modelId: string) => `m:${modelId}`,
  entry: (id: string) => `entry:${id}`,
  /** An asset's own responses (its stable URL, convex/assets.ts). */
  asset: (id: string) => `a:${id}`,
  assetList: (environmentId: string) => `assets:${environmentId}`,
  token: (id: string) => `t:${id}`,
  /** The tag the Studio's "Test purge" sends; nothing carries it. */
  test: (environmentId: string) => `test:${environmentId}`,
};

export async function deliverySettings(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
): Promise<Doc<"deliverySettings"> | null> {
  return await ctx.db
    .query("deliverySettings")
    .withIndex("by_env", (q) => q.eq("environmentId", environmentId))
    .unique();
}

export function configOf(row: Doc<"deliverySettings"> | null): DeliveryConfig {
  if (!row) return { ...DELIVERY_DEFAULTS };
  const { enabled, sMaxAge, staleWhileRevalidate, staleIfError, cacheTokenReads } = row;
  return { enabled, sMaxAge, staleWhileRevalidate, staleIfError, cacheTokenReads };
}

/**
 * What a Content API read touched, collected while it runs: the stages it read, whether it read
 * a release perspective, the models it listed. The GraphQL schema and the REST read fill it in.
 */
export class DeliveryTrace {
  readonly stages = new Set<string>();
  readonly lists = new Set<string>();
  release = false;
  assetList = false;
  private uncacheable = false;

  read(stage: string, release: boolean): void {
    this.stages.add(stage);
    if (release) this.release = true;
  }

  /** The read lists a model's entries (or looked one up and found nothing). */
  list(modelId: string): void {
    this.lists.add(modelId);
  }

  assets(): void {
    this.assetList = true;
  }

  /** Something in the read must never be stored: the change feed, an error. */
  noStore(): void {
    this.uncacheable = true;
  }

  /** Draft and release-perspective reads, errors and feed reads are never stored. */
  get storable(): boolean {
    return !this.uncacheable && !this.release && !this.stages.has(DRAFT);
  }
}

export const cachePlanV = v.object({
  /**
   * `public`: shared caches may store it. `token`: only the Tessera edge Worker may, keyed by
   * the token's hash. `private`: browsers may revalidate it, nothing shared stores it.
   * `no-store`: nothing stores it.
   */
  mode: v.union(
    v.literal("public"),
    v.literal("token"),
    v.literal("private"),
    v.literal("no-store"),
  ),
  sMaxAge: v.number(),
  staleWhileRevalidate: v.number(),
  staleIfError: v.number(),
  tags: v.array(v.string()),
});
export type CachePlan = Infer<typeof cachePlanV>;

export const NO_STORE: CachePlan = {
  mode: "no-store",
  sMaxAge: 0,
  staleWhileRevalidate: 0,
  staleIfError: 0,
  tags: [],
};

/** Cloudflare accepts 16 KB of `Cache-Tag`; past this many characters, entry keys give way. */
const MAX_TAG_LENGTH = 8_000;

/**
 * How a finished read may be cached. `views` are the entry views the read loaded (keys start
 * with the entry id, lib/contentQuery.ts `loadView`); `token` is the reader's token, null for a
 * public read.
 */
export async function planCache(
  ctx: QueryCtx,
  args: {
    environment: Doc<"environments">;
    snapshot: SchemaSnapshot;
    trace: DeliveryTrace;
    views: ReadonlyMap<string, Promise<EntryView | null>>;
    token: Doc<"apiTokens"> | null;
    status: number;
    body: string;
  },
): Promise<CachePlan> {
  const { environment, trace, token } = args;
  if (args.status !== 200 || !trace.storable) return NO_STORE;
  const config = configOf(await deliverySettings(ctx, environment._id));
  // Signed asset URLs expire: such a response is the reader's alone (lib/assetUrls.ts).
  let mode: CachePlan["mode"] =
    !config.enabled || containsSignedAssetUrl(args.body) ? "private" : token ? "token" : "public";
  let { sMaxAge, staleWhileRevalidate, staleIfError } = config;
  if (token && mode === "token") {
    // A token's reads are cached only when the environment opts in, only by the edge Worker
    // (keyed by the token's hash), and only for tokens that can't write.
    const readOnly = token.permissions.every((permission) => permission === "content:read");
    const left =
      token.expiresAt === undefined ? null : Math.floor((token.expiresAt - Date.now()) / 1000);
    if (!config.cacheTokenReads || !readOnly || token.kind !== undefined) mode = "private";
    // Nothing cached outlives the token.
    else if (left !== null && left <= 0) mode = "private";
    else if (left !== null) {
      sMaxAge = Math.min(sMaxAge, left);
      staleWhileRevalidate = Math.min(staleWhileRevalidate, left - sMaxAge);
      staleIfError = Math.min(staleIfError, left - sMaxAge);
    }
  }

  const tags = [cacheTag.project(environment.projectId), cacheTag.environment(environment._id)];
  for (const modelId of trace.lists) tags.push(cacheTag.model(modelId));
  if (trace.assetList) tags.push(cacheTag.assetList(environment._id));
  if (token && mode === "token") tags.push(cacheTag.token(token._id));
  const entryIds = new Set<string>();
  for (const key of args.views.keys()) entryIds.add(key.slice(0, key.indexOf("|")));
  const entryTags = [...entryIds].map(cacheTag.entry);
  if ([...tags, ...entryTags].join(",").length <= MAX_TAG_LENGTH) {
    tags.push(...entryTags);
  } else {
    // Too many entries to list: their models' keys cover them (any publish there purges).
    const views = await Promise.all([...args.views.values()].map((view) => view.catch(() => null)));
    const modelIds = new Set<string>();
    for (const view of views) {
      const model = view && args.snapshot.models.find((m) => m.apiId === view.modelApiId);
      if (model) modelIds.add(model.id);
    }
    for (const modelId of modelIds) {
      if (!trace.lists.has(modelId)) tags.push(cacheTag.model(modelId));
    }
  }
  // A private read still lists its keys: no shared cache keeps it, but the reader's own cache
  // (a frontend's data cache, tagged by them) can, and drop it when a webhook names a key.
  return { mode, sMaxAge, staleWhileRevalidate, staleIfError, tags };
}

/** Request headers that change a read's response besides the URL (`Tessera-Locales`: L10N-02). */
const VARY =
  "Authorization, X-Tessera-Project, X-Tessera-Environment, X-Tessera-Stega, X-Tessera-Source-Map, Tessera-Locales";

/** The header the edge Worker reads to cache a token read; shared caches never see it as theirs. */
export const EDGE_CACHE_HEADER = "Tessera-Edge-Cache";

/** The caching headers of a response under `plan`. */
export function cacheHeaders(plan: CachePlan): Record<string, string> {
  const freshness = `s-maxage=${plan.sMaxAge}, stale-while-revalidate=${plan.staleWhileRevalidate}, stale-if-error=${plan.staleIfError}`;
  switch (plan.mode) {
    case "public":
      return {
        "Cache-Control": `public, max-age=0, ${freshness}`,
        "Surrogate-Key": plan.tags.join(" "),
        "Cache-Tag": plan.tags.join(","),
        Vary: VARY,
      };
    case "token":
      return {
        "Cache-Control": "private, max-age=0",
        [EDGE_CACHE_HEADER]: freshness,
        "Surrogate-Key": plan.tags.join(" "),
        "Cache-Tag": plan.tags.join(","),
        Vary: VARY,
      };
    case "private":
      return {
        "Cache-Control": "private, max-age=0",
        ...(plan.tags.length > 0 ? { "Surrogate-Key": plan.tags.join(" ") } : {}),
        Vary: VARY,
      };
    case "no-store":
      return { "Cache-Control": "private, no-store" };
  }
}

/** A strong ETag of a response body: its SHA-256, base64url. */
export async function etagOf(body: string): Promise<string> {
  const digest = new Uint8Array(
    await crypto.subtle.digest("SHA-256", new TextEncoder().encode(body)),
  );
  let binary = "";
  for (const byte of digest) binary += String.fromCharCode(byte);
  return `"${btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}"`;
}

/** Whether an `If-None-Match` header names `etag` (weak comparison, as RFC 9110 asks for GETs). */
export function matchesEtag(ifNoneMatch: string | null, etag: string): boolean {
  if (!ifNoneMatch) return false;
  return ifNoneMatch
    .split(",")
    .map((candidate) => candidate.trim().replace(/^W\//, ""))
    .some((candidate) => candidate === "*" || candidate === etag);
}

/** Stega and source maps (docs/VISUAL-EDITING.md) annotate a read for one editor's preview. */
function wantsAnnotations(request: Request): boolean {
  const params = new URL(request.url).searchParams;
  return (
    request.headers.has("X-Tessera-Stega") ||
    request.headers.has("X-Tessera-Source-Map") ||
    params.has("stega") ||
    params.has("sourceMap")
  );
}

/**
 * The HTTP response of a Content API read: its caching headers, an ETag, and 304 when the
 * request's `If-None-Match` names it. Only GETs are cacheable; any other request, or a result
 * without a plan, is `no-store`.
 */
export async function deliveryResponse(
  request: Request,
  result: { status: number; body: string; cache?: CachePlan | undefined },
  headers: Record<string, string>,
): Promise<Response> {
  const cache =
    request.method === "GET" && result.cache && !wantsAnnotations(request)
      ? result.cache
      : NO_STORE;
  const all: Record<string, string> = {
    ...headers,
    "Content-Type": "application/json",
    ...cacheHeaders(cache),
  };
  if (cache.mode === "no-store" || result.status !== 200) {
    return new Response(result.body, { status: result.status, headers: all });
  }
  const etag = await etagOf(result.body);
  all.ETag = etag;
  if (matchesEtag(request.headers.get("If-None-Match"), etag)) {
    const { "Content-Type": _type, ...rest } = all;
    return new Response(null, { status: 304, headers: rest });
  }
  return new Response(result.body, { status: result.status, headers: all });
}

/** Purges whose tags pass this many collapse into a purge of the whole environment. */
export const MAX_PURGE_TAGS = 300;
/** A purge waits this long before its first attempt, so a burst of changes goes out as one. */
export const PURGE_DELAY_MS = 1_000;
/** Waits before the 2nd, 3rd… attempt; the last failure marks the purge failed. */
export const PURGE_RETRY_DELAYS_MS = [10_000, 60_000, 5 * 60_000, 30 * 60_000, 2 * 60 * 60_000];
export const MAX_PURGE_ATTEMPTS = PURGE_RETRY_DELAYS_MS.length + 1;

/** Whether the environment has somewhere to send purges: the edge Worker or a Cloudflare zone. */
export function hasPurgeTargets(row: Doc<"deliverySettings"> | null): boolean {
  return Boolean(
    row &&
      ((row.edgePurgeUrl && row.edgePurgeSecret) ||
        (row.cloudflareZoneId && row.cloudflareApiToken)),
  );
}

/**
 * Queues a purge of `tags` for the environment's edge cache, when it has one configured. Tags
 * join a purge that is still waiting for its first attempt, so a burst of changes is one purge.
 * `force` purges also while caching is off (turning it off).
 */
export async function enqueuePurge(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  tags: readonly string[],
  reason: string,
  options: { force?: boolean } = {},
): Promise<Id<"cdnPurges"> | null> {
  const row = await deliverySettings(ctx, environmentId);
  if (!row || (!row.enabled && !options.force) || !hasPurgeTargets(row) || tags.length === 0) {
    return null;
  }
  const collapse = (all: string[]) =>
    all.length > MAX_PURGE_TAGS ? [cacheTag.environment(environmentId)] : all;
  const queued = (
    await ctx.db
      .query("cdnPurges")
      .withIndex("by_env_status", (q) =>
        q.eq("environmentId", environmentId).eq("status", "queued"),
      )
      .take(20)
  ).find((purge) => purge.attempts === 0);
  if (queued) {
    await ctx.db.patch(queued._id, {
      tags: collapse([...new Set([...queued.tags, ...tags])]),
      reasons: [...new Set([...queued.reasons, reason])].slice(0, 20),
    });
    return queued._id;
  }
  const purgeId = await ctx.db.insert("cdnPurges", {
    projectId: row.projectId,
    environmentId,
    tags: collapse([...new Set(tags)]),
    reasons: [reason],
    status: "queued",
    attempts: 0,
  });
  await ctx.scheduler.runAfter(PURGE_DELAY_MS, internal.delivery.send, { purgeId });
  return purgeId;
}

/**
 * The surrogate keys a content change makes stale: what `purgeForChange` purges, and what the
 * change's webhook event lists as `cacheTags` (lib/webhooks.ts). Draft edits make nothing stale:
 * drafts are never cached. A publish, unpublish, delete, restore or purge in a cached stage
 * covers the entry and its model's lists. Asset changes cover asset lists; changing or deleting
 * an asset also covers the environment, since entries embed it. `stages: null` is every stage.
 */
export function staleTags(change: {
  environmentId: Id<"environments">;
  type: "entry" | "asset";
  action: string;
  targetId: string;
  modelId?: string | undefined;
  stages: readonly string[] | null;
}): string[] {
  const { environmentId } = change;
  if (change.type === "asset") {
    return change.action === "create"
      ? [cacheTag.assetList(environmentId)]
      : [
          cacheTag.asset(change.targetId),
          cacheTag.assetList(environmentId),
          cacheTag.environment(environmentId),
        ];
  }
  if (change.stages && !change.stages.some((stage) => stage !== DRAFT)) return [];
  return [
    cacheTag.entry(change.targetId),
    ...(change.modelId ? [cacheTag.model(change.modelId)] : []),
  ];
}

/** Queues the purge a content change implies (called where lib/changes.ts records it). */
export async function purgeForChange(
  ctx: MutationCtx,
  change: {
    environmentId: Id<"environments">;
    type: "entry" | "asset";
    action: string;
    targetId: string;
    modelId?: string | undefined;
    stages: readonly string[];
  },
): Promise<void> {
  const tags = staleTags(change);
  if (tags.length === 0) return;
  await enqueuePurge(ctx, change.environmentId, tags, `${change.type}.${change.action}`);
}

/** Where a purge goes and with which credentials (still sealed). */
export interface PurgeJob {
  tags: string[];
  edgePurgeUrl?: string | undefined;
  edgePurgeSecret?: string | undefined;
  cloudflareZoneId?: string | undefined;
  cloudflareApiToken?: string | undefined;
}

export const EDGE_SECRET_PURPOSE = "cdn-edge-purge";
export const CLOUDFLARE_TOKEN_PURPOSE = "cdn-cloudflare-token";
const CLOUDFLARE_API = "https://api.cloudflare.com/client/v4";
/** Tags per Cloudflare purge call: the smallest limit across plans. */
const CLOUDFLARE_TAGS_PER_CALL = 30;
const PURGE_TIMEOUT_MS = 10_000;

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Sends one purge to every configured target; each answers for itself. The edge Worker's URL is
 * a project setting, so it goes through the SSRF guard (lib/remoteFetch.ts); Cloudflare's API
 * is a fixed public host.
 */
export async function sendPurge(ctx: Outbound, job: PurgeJob): Promise<PurgeResult[]> {
  const results: PurgeResult[] = [];
  if (job.edgePurgeUrl && job.edgePurgeSecret) {
    try {
      const secret = await openSecret(job.edgePurgeSecret, EDGE_SECRET_PURPOSE);
      const response = await safeFetch(
        ctx,
        job.edgePurgeUrl,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
          body: JSON.stringify({ tags: job.tags }),
        },
        { timeoutMs: PURGE_TIMEOUT_MS, maxBytes: 300, followRedirects: false, truncate: true },
      );
      const ok = response.status >= 200 && response.status < 300;
      results.push({
        target: "edge",
        ok,
        status: response.status,
        ...(ok ? {} : { error: response.text }),
      });
    } catch (error) {
      results.push({ target: "edge", ok: false, error: errorText(error) });
    }
  }
  if (job.cloudflareZoneId && job.cloudflareApiToken) {
    try {
      const token = await openSecret(job.cloudflareApiToken, CLOUDFLARE_TOKEN_PURPOSE);
      let failure: PurgeResult | null = null;
      for (let at = 0; at < job.tags.length && !failure; at += CLOUDFLARE_TAGS_PER_CALL) {
        const response = await fetch(
          `${CLOUDFLARE_API}/zones/${encodeURIComponent(job.cloudflareZoneId)}/purge_cache`,
          {
            method: "POST",
            headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
            body: JSON.stringify({ tags: job.tags.slice(at, at + CLOUDFLARE_TAGS_PER_CALL) }),
            signal: AbortSignal.timeout(PURGE_TIMEOUT_MS),
          },
        );
        if (!response.ok) {
          failure = {
            target: "cloudflare",
            ok: false,
            status: response.status,
            error: (await response.text()).slice(0, 300),
          };
        }
      }
      results.push(failure ?? { target: "cloudflare", ok: true, status: 200 });
    } catch (error) {
      results.push({ target: "cloudflare", ok: false, error: errorText(error) });
    }
  }
  return results;
}
