import { assetKindV, type Permission } from "@tessera/core";
import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  internalAction,
  internalMutation,
  internalQuery,
  type QueryCtx,
} from "./_generated/server";
import { fetchAssetFromUrl, insertAsset, updateAsset } from "./assets";
import { authenticateToken } from "./lib/apiTokens";
import { folderIdByPath, folderPath, listLibraryAssets } from "./lib/assetLibrary";
import { storedFileV, storeFile } from "./lib/assetStorage";
import { assetFileUrl } from "./lib/assetUrls";
import { audit } from "./lib/audit";
import { tokenEnvironment } from "./lib/environments";
import { fail } from "./lib/errors";
import { startRelease } from "./lib/publishing";
import { entryActionV } from "./lib/publishingSchema";
import { TOKEN_ACTOR } from "./lib/webhooks";
import { addReleaseItems, createRelease, scheduleRelease } from "./releases";

/**
 * The MCP server's release and asset tools (AI-04, lib/mcp.ts, docs/MCP.md), as the client's
 * token: API tokens and MCP OAuth tokens. Each checks the token's permission and acts as
 * `token:<id>` through the same functions the Studio uses, so validation, the audit log,
 * webhooks and the change feed are the same. Failures throw (the MCP server reports them to the
 * agent) so a write that fails changes nothing.
 */

/** The token's row and environment, when it holds `permission`. */
async function tokenCaller(ctx: QueryCtx, secret: string, permission: Permission) {
  const token = await authenticateToken(ctx, secret, "mcp");
  if (!token) fail("UNAUTHENTICATED", "Invalid or expired token");
  const environment = await tokenEnvironment(ctx, token);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  if (!token.permissions.includes(permission)) {
    fail("FORBIDDEN", `This token can't do that: it needs ${permission}`);
  }
  return { token, environment, actorId: `${TOKEN_ACTOR}${token._id}` };
}

/** A release of the token's environment, by id. */
async function releaseOf(ctx: QueryCtx, environment: Doc<"environments">, id: string) {
  const releaseId = ctx.db.normalizeId("releases", id);
  const release = releaseId ? await ctx.db.get(releaseId) : null;
  if (!release || release.environmentId !== environment._id) {
    fail("NOT_FOUND", "Release not found; list_releases has their ids");
  }
  return release;
}

/** A release with its items, as the tools return it. */
async function releaseJson(ctx: QueryCtx, release: Doc<"releases">) {
  const items = await ctx.db
    .query("releaseItems")
    .withIndex("by_release", (q) => q.eq("releaseId", release._id))
    .take(500);
  return {
    id: release._id,
    name: release.name,
    description: release.description ?? null,
    status: release.status,
    runAt: release.runAt === undefined ? null : new Date(release.runAt).toISOString(),
    allowBatched: release.allowBatched,
    error: release.error ?? null,
    items: items.map((item) => ({
      entryId: item.entryId,
      action: item.action,
      stage: item.stage,
      locales: item.locales ?? null,
      status: item.status,
      error: item.error ?? item.problem ?? null,
    })),
  };
}

export const listReleases = internalQuery({
  args: { token: v.string(), status: v.optional(v.string()) },
  returns: v.any(),
  handler: async (ctx, args) => {
    const { environment } = await tokenCaller(ctx, args.token, "content:read");
    const rows = await ctx.db
      .query("releases")
      .withIndex("by_env_runAt", (q) => q.eq("environmentId", environment._id))
      .take(200);
    const shown = rows
      .filter((release) => !args.status || release.status === args.status)
      .sort((a, b) => b.updatedAt - a.updatedAt);
    return { releases: await Promise.all(shown.map((release) => releaseJson(ctx, release))) };
  },
});

export const createReleaseAs = internalMutation({
  args: {
    token: v.string(),
    name: v.string(),
    description: v.optional(v.string()),
    allowBatched: v.optional(v.boolean()),
  },
  returns: v.any(),
  handler: async (ctx, { token, ...args }) => {
    const { environment, actorId } = await tokenCaller(ctx, token, "content:publish");
    const releaseId = await createRelease(ctx, environment, actorId, args);
    const release = await ctx.db.get(releaseId);
    return release ? await releaseJson(ctx, release) : null;
  },
});

export const addToRelease = internalMutation({
  args: {
    token: v.string(),
    releaseId: v.string(),
    entryIds: v.array(v.string()),
    action: entryActionV,
    stage: v.optional(v.string()),
    locales: v.optional(v.array(v.string())),
  },
  returns: v.any(),
  handler: async (ctx, { token: secret, releaseId, entryIds, ...plan }) => {
    const { token, environment, actorId } = await tokenCaller(ctx, secret, "content:publish");
    const release = await releaseOf(ctx, environment, releaseId);
    const stage = plan.stage ?? "PUBLISHED";
    // Like publishing over the API: only to stages the token may use.
    if (!token.stages.includes(stage)) fail("FORBIDDEN", `This token can't use the ${stage} stage`);
    const ids: Id<"entries">[] = entryIds.map((id) => {
      const entryId = ctx.db.normalizeId("entries", id);
      if (!entryId) fail("NOT_FOUND", `There's no entry ${id}`);
      return entryId;
    });
    const result = await addReleaseItems(ctx, release, environment, {
      entryIds: ids,
      action: plan.action,
      stage,
      ...(plan.locales ? { locales: plan.locales } : {}),
    });
    await audit(ctx, {
      projectId: release.projectId,
      environmentId: release.environmentId,
      actorId,
      action: "release.item.add",
      targetType: "release",
      targetId: release._id,
      details: { name: release.name, entries: ids, action: plan.action, stage },
    });
    return {
      ...result,
      release: await releaseJson(ctx, (await ctx.db.get(release._id)) ?? release),
    };
  },
});

export const scheduleReleaseAs = internalMutation({
  args: {
    token: v.string(),
    releaseId: v.string(),
    runAt: v.string(),
    timezone: v.optional(v.string()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const { environment, actorId } = await tokenCaller(ctx, args.token, "content:publish");
    const release = await releaseOf(ctx, environment, args.releaseId);
    const runAt = Date.parse(args.runAt);
    if (Number.isNaN(runAt)) fail("VALIDATION_FAILED", "runAt must be an ISO 8601 date and time");
    await scheduleRelease(ctx, release, actorId, runAt, args.timezone);
    return await releaseJson(ctx, (await ctx.db.get(release._id)) ?? release);
  },
});

export const runReleaseAs = internalMutation({
  args: { token: v.string(), releaseId: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const { environment, actorId } = await tokenCaller(ctx, args.token, "content:publish");
    const release = await releaseOf(ctx, environment, args.releaseId);
    await startRelease(ctx, release, actorId);
    return { id: release._id, status: "running" };
  },
});

/** An asset as the tools return it: its file URL (signed for private ones) and texts. */
async function assetJson(ctx: QueryCtx, asset: Doc<"assets">) {
  return {
    id: asset._id,
    fileName: asset.fileName,
    mimeType: asset.mimeType,
    kind: asset.kind,
    size: asset.size,
    width: asset.width ?? null,
    height: asset.height ?? null,
    alt: asset.alt,
    title: asset.title,
    folder: await folderPath(ctx, asset.folderId),
    tags: asset.tags ?? [],
    visibility: asset.visibility ?? "public",
    url: await assetFileUrl(ctx, asset, { publicRead: false }),
    createdAt: new Date(asset._creationTime).toISOString(),
  };
}

export const listAssets = internalQuery({
  args: {
    token: v.string(),
    search: v.optional(v.string()),
    kind: v.optional(assetKindV),
    folder: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    first: v.optional(v.number()),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const { environment } = await tokenCaller(ctx, args.token, "content:read");
    const limit = Math.max(1, Math.min(Math.floor(args.first ?? 25), 100));
    const search = args.search?.trim();
    const rows = search
      ? await ctx.db
          .query("assets")
          .withSearchIndex("search_text", (q) => {
            const base = q.search("searchText", search).eq("environmentId", environment._id);
            return args.kind ? base.eq("kind", args.kind) : base;
          })
          .take(limit)
      : await listLibraryAssets(ctx, environment._id, {
          ...(args.kind ? { kind: args.kind } : {}),
          ...(args.folder !== undefined ? { folderPath: args.folder } : {}),
          ...(args.tags ? { tags: args.tags } : {}),
          limit,
        });
    return { assets: await Promise.all(rows.map((asset) => assetJson(ctx, asset))) };
  },
});

/** An asset of the token's environment, by id. */
async function assetIn(ctx: QueryCtx, environment: Doc<"environments">, id: string) {
  const assetId = ctx.db.normalizeId("assets", id);
  const asset = assetId ? await ctx.db.get(assetId) : null;
  if (!asset || asset.environmentId !== environment._id) fail("NOT_FOUND", "Asset not found");
  return asset;
}

export const getAsset = internalQuery({
  args: { token: v.string(), id: v.string() },
  returns: v.any(),
  handler: async (ctx, args) => {
    const { environment } = await tokenCaller(ctx, args.token, "content:read");
    return await assetJson(ctx, await assetIn(ctx, environment, args.id));
  },
});

/** Whether the token may upload, and the folder a path names; checked before downloading. */
export const checkUpload = internalQuery({
  args: { token: v.string(), folder: v.optional(v.string()) },
  returns: v.union(v.id("assetFolders"), v.null()),
  handler: async (ctx, args) => {
    const { environment } = await tokenCaller(ctx, args.token, "content:create");
    if (!args.folder) return null;
    const folderId = await folderIdByPath(ctx, environment._id, args.folder);
    if (folderId === null) fail("NOT_FOUND", `There's no folder "${args.folder}"`);
    return folderId ?? null;
  },
});

export const insertUploaded = internalMutation({
  args: {
    token: v.string(),
    file: storedFileV,
    fileName: v.string(),
    folderId: v.optional(v.id("assetFolders")),
  },
  returns: v.any(),
  handler: async (ctx, args) => {
    const { environment, actorId } = await tokenCaller(ctx, args.token, "content:create");
    const { assetId, duplicate } = await insertAsset(ctx, environment, actorId, {
      file: args.file,
      fileName: args.fileName,
      ...(args.folderId ? { folderId: args.folderId } : {}),
    });
    const asset = await ctx.db.get(assetId);
    return { duplicate, asset: asset ? await assetJson(ctx, asset) : null };
  },
});

/** Downloads a file from a URL into the asset library, as the token. */
export const uploadFromUrl = internalAction({
  args: { token: v.string(), url: v.string(), folder: v.optional(v.string()) },
  returns: v.any(),
  handler: async (ctx, args): Promise<unknown> => {
    const folderId = await ctx.runQuery(internal.mcpTools.checkUpload, {
      token: args.token,
      ...(args.folder ? { folder: args.folder } : {}),
    });
    const download = await fetchAssetFromUrl(args.url);
    // The deployment's storage: Convex, or R2 when configured (lib/assetStorage.ts).
    const file = await storeFile(ctx, new Uint8Array(download.body), {
      fileName: download.fileName,
      contentType: download.contentType,
    });
    return await ctx.runMutation(internal.mcpTools.insertUploaded, {
      token: args.token,
      file,
      fileName: download.fileName,
      ...(folderId ? { folderId } : {}),
    });
  },
});

export const updateAssetAs = internalMutation({
  args: {
    token: v.string(),
    id: v.string(),
    fileName: v.optional(v.string()),
    locale: v.optional(v.string()),
    alt: v.optional(v.string()),
    title: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    folder: v.optional(v.string()),
  },
  returns: v.any(),
  handler: async (ctx, { token: secret, id, folder, ...change }) => {
    const { token, environment, actorId } = await tokenCaller(ctx, secret, "content:update");
    const asset = await assetIn(ctx, environment, id);
    const folderId =
      folder === undefined ? undefined : await folderIdByPath(ctx, environment._id, folder);
    if (folderId === null) fail("NOT_FOUND", `There's no folder "${folder}"`);
    await updateAsset(
      ctx,
      asset,
      { userId: actorId, permissions: token.permissions },
      { ...change, ...(folder !== undefined ? { folderId: folderId ?? null } : {}) },
    );
    await audit(ctx, {
      projectId: asset.projectId,
      environmentId: asset.environmentId,
      actorId,
      action: "asset.update",
      targetType: "asset",
      targetId: asset._id,
      details: {
        fileName: asset.fileName,
        changed: [...Object.keys(change), ...(folder !== undefined ? ["folder"] : [])],
      },
    });
    const updated = await ctx.db.get(asset._id);
    return updated ? await assetJson(ctx, updated) : null;
  },
});
