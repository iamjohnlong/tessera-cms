import { assetKind, assetKindV, focalPointV, imageSize } from "@tessera/core";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { v } from "convex/values";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  mutation,
  type QueryCtx,
  query,
} from "./_generated/server";
import { requirePermission } from "./lib/access";
import { audit } from "./lib/audit";
import { recordAssetChange } from "./lib/changes";
import { deleteFileIfUnused } from "./lib/environments";
import { fail } from "./lib/errors";
import { emitWebhookEvent } from "./lib/webhooks";

/**
 * The asset library: files uploaded to an environment and stored in Convex file storage.
 * Uploading a file that's already there (same SHA-256) returns the existing asset. Image sizes
 * are read from the file after upload; the Studio sends a tiny preview and the dominant color.
 */

/** Largest file the library takes. */
export const MAX_ASSET_BYTES = 100 * 1024 * 1024;
/** Image headers are read from at most this many bytes. */
const HEADER_BYTES = 2 * 1024 * 1024;
const LQIP_PATTERN = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_LQIP_LENGTH = 4096;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/;

export const assetV = v.object({
  _id: v.id("assets"),
  _creationTime: v.number(),
  fileName: v.string(),
  mimeType: v.string(),
  kind: assetKindV,
  size: v.number(),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  lqip: v.optional(v.string()),
  dominantColor: v.optional(v.string()),
  focalPoint: v.optional(focalPointV),
  alt: v.record(v.string(), v.string()),
  title: v.record(v.string(), v.string()),
  url: v.union(v.string(), v.null()),
  updatedAt: v.number(),
});

async function environmentOf(ctx: QueryCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

async function assetOf(ctx: QueryCtx, assetId: Id<"assets">) {
  const asset = await ctx.db.get(assetId);
  if (!asset) fail("NOT_FOUND", "Asset not found");
  return asset;
}

/** An asset as the Studio sees it, with the file's URL. */
async function toView(ctx: QueryCtx, asset: Doc<"assets">) {
  const {
    projectId: _p,
    environmentId: _e,
    storageId,
    sha256: _s,
    searchText: _t,
    createdBy: _c,
    ...view
  } = asset;
  return { ...view, url: await ctx.storage.getUrl(storageId) };
}

const searchTextOf = (asset: Pick<Doc<"assets">, "fileName" | "alt" | "title">) =>
  [asset.fileName, ...Object.values(asset.title), ...Object.values(asset.alt)].join("\n");

/** A URL to upload one file to; the upload answers with a storage id for `create`. */
export const generateUploadUrl = mutation({
  args: { environmentId: v.id("environments") },
  returns: v.string(),
  handler: async (ctx, { environmentId }) => {
    const environment = await environmentOf(ctx, environmentId);
    await requirePermission(ctx, environment.projectId, "content:create");
    return await ctx.storage.generateUploadUrl();
  },
});

/** Adds an uploaded file to the library, or returns the asset that already holds it. */
export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    storageId: v.id("_storage"),
    fileName: v.string(),
    lqip: v.optional(v.string()),
    dominantColor: v.optional(v.string()),
  },
  returns: v.object({ assetId: v.id("assets"), duplicate: v.boolean() }),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:create");
    const file = await ctx.db.system.get("_storage", args.storageId);
    if (!file) fail("NOT_FOUND", "The upload wasn't found; upload the file again");
    if (file.size > MAX_ASSET_BYTES) {
      await ctx.storage.delete(args.storageId);
      fail("VALIDATION_FAILED", `Files can be up to ${MAX_ASSET_BYTES / 1024 / 1024} MB`);
    }
    const existing = await ctx.db
      .query("assets")
      .withIndex("by_env_sha", (q) =>
        q.eq("environmentId", environment._id).eq("sha256", file.sha256),
      )
      .first();
    if (existing) {
      await ctx.storage.delete(args.storageId);
      return { assetId: existing._id, duplicate: true };
    }
    const fileName = args.fileName.trim().slice(0, 255) || "file";
    if (
      args.lqip !== undefined &&
      (args.lqip.length > MAX_LQIP_LENGTH || !LQIP_PATTERN.test(args.lqip))
    ) {
      fail("VALIDATION_FAILED", "The preview must be a small base64 image data URL");
    }
    if (args.dominantColor !== undefined && !COLOR_PATTERN.test(args.dominantColor)) {
      fail("VALIDATION_FAILED", "The dominant color must look like #1e293b");
    }
    const mimeType =
      (file.contentType ?? "application/octet-stream").split(";")[0]?.trim().toLowerCase() ??
      "application/octet-stream";
    const kind = assetKind(mimeType);
    const assetId = await ctx.db.insert("assets", {
      projectId: environment.projectId,
      environmentId: environment._id,
      storageId: args.storageId,
      fileName,
      mimeType,
      kind,
      size: file.size,
      sha256: file.sha256,
      ...(args.lqip !== undefined ? { lqip: args.lqip } : {}),
      ...(args.dominantColor !== undefined ? { dominantColor: args.dominantColor } : {}),
      alt: {},
      title: {},
      searchText: fileName,
      createdBy: userId,
      updatedAt: Date.now(),
    });
    if (kind === "image") await ctx.scheduler.runAfter(0, internal.assets.analyze, { assetId });
    await audit(ctx, {
      projectId: environment.projectId,
      environmentId: environment._id,
      actorId: userId,
      action: "asset.create",
      targetType: "asset",
      targetId: assetId,
      details: { fileName, mimeType, size: file.size },
    });
    await emitWebhookEvent(ctx, {
      environment,
      event: "asset.create",
      actorId: userId,
      asset: { id: assetId, fileName, mimeType },
    });
    // Change feed (lib/changes.ts).
    await recordAssetChange(ctx, { environmentId: environment._id, assetId, action: "create" });
    return { assetId, duplicate: false };
  },
});

export const storageIdOf = internalQuery({
  args: { assetId: v.id("assets") },
  returns: v.union(v.id("_storage"), v.null()),
  handler: async (ctx, { assetId }) => (await ctx.db.get(assetId))?.storageId ?? null,
});

export const setSize = internalMutation({
  args: { assetId: v.id("assets"), width: v.number(), height: v.number() },
  returns: v.null(),
  handler: async (ctx, { assetId, width, height }) => {
    if (await ctx.db.get(assetId)) await ctx.db.patch(assetId, { width, height });
    return null;
  },
});

/** Reads an image's width and height from the stored file. */
export const analyze = internalAction({
  args: { assetId: v.id("assets") },
  returns: v.null(),
  handler: async (ctx, { assetId }) => {
    const storageId = await ctx.runQuery(internal.assets.storageIdOf, { assetId });
    const blob = storageId ? await ctx.storage.get(storageId) : null;
    if (!blob) return null;
    const size = imageSize(new Uint8Array(await blob.slice(0, HEADER_BYTES).arrayBuffer()));
    if (size) await ctx.runMutation(internal.assets.setSize, { assetId, ...size });
    return null;
  },
});

/** Fails unless the caller may add assets to the environment. */
export const checkUploadAccess = internalQuery({
  args: { environmentId: v.id("environments") },
  returns: v.null(),
  handler: async (ctx, { environmentId }) => {
    const environment = await environmentOf(ctx, environmentId);
    await requirePermission(ctx, environment.projectId, "content:create");
    return null;
  },
});

/** The file name in a URL's path, or a fallback. */
function fileNameFromUrl(url: URL): string {
  const last = url.pathname.split("/").filter(Boolean).at(-1);
  try {
    return last ? decodeURIComponent(last) : "download";
  } catch {
    return last ?? "download";
  }
}

/** Downloads a file from a public URL into the library. */
export const importFromUrl = action({
  args: { environmentId: v.id("environments"), url: v.string() },
  returns: v.object({ assetId: v.id("assets"), duplicate: v.boolean() }),
  handler: async (ctx, args): Promise<{ assetId: Id<"assets">; duplicate: boolean }> => {
    await ctx.runQuery(internal.assets.checkUploadAccess, { environmentId: args.environmentId });
    let url: URL;
    try {
      url = new URL(args.url.trim());
    } catch {
      fail("VALIDATION_FAILED", "Enter a full URL, like https://example.com/photo.jpg");
    }
    if (url.protocol !== "http:" && url.protocol !== "https:") {
      fail("VALIDATION_FAILED", "Only http and https URLs can be imported");
    }
    let response: Response;
    try {
      response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
    } catch {
      fail("VALIDATION_FAILED", "The file couldn't be downloaded");
    }
    if (!response.ok) fail("VALIDATION_FAILED", `The server answered ${response.status}`);
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > MAX_ASSET_BYTES) {
      fail("VALIDATION_FAILED", `Files can be up to ${MAX_ASSET_BYTES / 1024 / 1024} MB`);
    }
    const body = await response.arrayBuffer();
    if (body.byteLength > MAX_ASSET_BYTES) {
      fail("VALIDATION_FAILED", `Files can be up to ${MAX_ASSET_BYTES / 1024 / 1024} MB`);
    }
    const contentType = response.headers.get("content-type") ?? "application/octet-stream";
    const storageId = await ctx.storage.store(new Blob([body], { type: contentType }));
    return await ctx.runMutation(api.assets.create, {
      environmentId: args.environmentId,
      storageId,
      fileName: fileNameFromUrl(url),
    });
  },
});

/** The library, newest first; filtered by kind, or searched by name, title and alt text. */
export const list = query({
  args: {
    environmentId: v.id("environments"),
    kind: v.optional(assetKindV),
    search: v.optional(v.string()),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(assetV),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const search = args.search?.trim();
    if (search) {
      const hits = await ctx.db
        .query("assets")
        .withSearchIndex("search_text", (q) => {
          const base = q.search("searchText", search).eq("environmentId", environment._id);
          return args.kind ? base.eq("kind", args.kind) : base;
        })
        .take(60);
      return {
        page: await Promise.all(hits.map((asset) => toView(ctx, asset))),
        isDone: true,
        continueCursor: "",
      };
    }
    const numItems = Math.min(args.paginationOpts.numItems, 100);
    const kind = args.kind;
    const result = kind
      ? await ctx.db
          .query("assets")
          .withIndex("by_env_kind", (q) => q.eq("environmentId", environment._id).eq("kind", kind))
          .order("desc")
          .paginate({ ...args.paginationOpts, numItems })
      : await ctx.db
          .query("assets")
          .withIndex("by_env", (q) => q.eq("environmentId", environment._id))
          .order("desc")
          .paginate({ ...args.paginationOpts, numItems });
    return { ...result, page: await Promise.all(result.page.map((asset) => toView(ctx, asset))) };
  },
});

export const get = query({
  args: { assetId: v.id("assets") },
  returns: v.union(assetV, v.null()),
  handler: async (ctx, { assetId }) => {
    const asset = await ctx.db.get(assetId);
    if (!asset) return null;
    await requirePermission(ctx, asset.projectId, "content:read");
    return await toView(ctx, asset);
  },
});

/** Assets by id, in order; null for ids that aren't assets of the environment. */
export const getMany = query({
  args: { environmentId: v.id("environments"), assetIds: v.array(v.string()) },
  returns: v.array(v.union(assetV, v.null())),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    if (args.assetIds.length > 100) fail("VALIDATION_FAILED", "Ask for at most 100 assets at once");
    return await Promise.all(
      args.assetIds.map(async (id) => {
        const assetId = ctx.db.normalizeId("assets", id);
        const asset = assetId ? await ctx.db.get(assetId) : null;
        return asset && asset.environmentId === environment._id ? await toView(ctx, asset) : null;
      }),
    );
  },
});

const setLocaleText = (texts: Record<string, string>, locale: string, value: string) => {
  const { [locale]: _previous, ...rest } = texts;
  const trimmed = value.trim();
  return trimmed ? { ...rest, [locale]: trimmed.slice(0, 1000) } : rest;
};

/** Renames an asset, sets its alt text and title in one locale, or moves its focal point. */
export const update = mutation({
  args: {
    assetId: v.id("assets"),
    fileName: v.optional(v.string()),
    locale: v.optional(v.string()),
    alt: v.optional(v.string()),
    title: v.optional(v.string()),
    focalPoint: v.optional(v.union(focalPointV, v.null())),
  },
  returns: v.null(),
  handler: async (ctx: MutationCtx, args) => {
    const asset = await assetOf(ctx, args.assetId);
    await requirePermission(ctx, asset.projectId, "content:update");
    const environment = await environmentOf(ctx, asset.environmentId);
    const patch: Partial<Doc<"assets">> = { updatedAt: Date.now() };
    if (args.fileName !== undefined) {
      const fileName = args.fileName.trim();
      if (!fileName || fileName.length > 255) {
        fail("VALIDATION_FAILED", "A file name has 1 to 255 characters", { field: "fileName" });
      }
      patch.fileName = fileName;
    }
    if (args.alt !== undefined || args.title !== undefined) {
      const locale = args.locale ?? environment.defaultLocale;
      if (!environment.locales.some((candidate) => candidate.code === locale)) {
        fail("VALIDATION_FAILED", `Locale "${locale}" isn't configured`);
      }
      if (args.alt !== undefined) patch.alt = setLocaleText(asset.alt, locale, args.alt);
      if (args.title !== undefined) patch.title = setLocaleText(asset.title, locale, args.title);
    }
    if (args.focalPoint !== undefined) {
      const point = args.focalPoint;
      if (point && !(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) {
        fail("VALIDATION_FAILED", "A focal point lies between 0 and 1 on both axes");
      }
      patch.focalPoint = point ?? undefined;
    }
    await ctx.db.patch(asset._id, {
      ...patch,
      searchText: searchTextOf({
        fileName: patch.fileName ?? asset.fileName,
        alt: patch.alt ?? asset.alt,
        title: patch.title ?? asset.title,
      }),
    });
    // Change feed (lib/changes.ts).
    await recordAssetChange(ctx, {
      environmentId: asset.environmentId,
      assetId: asset._id,
      action: "update",
    });
    return null;
  },
});

/** Deletes an asset and its file. Entries that used it show nothing in its place. */
export const remove = mutation({
  args: { assetId: v.id("assets") },
  returns: v.null(),
  handler: async (ctx, { assetId }) => {
    const asset = await assetOf(ctx, assetId);
    const { userId } = await requirePermission(ctx, asset.projectId, "content:delete");
    await ctx.db.delete(asset._id);
    await deleteFileIfUnused(ctx, asset.storageId);
    await audit(ctx, {
      projectId: asset.projectId,
      environmentId: asset.environmentId,
      actorId: userId,
      action: "asset.delete",
      targetType: "asset",
      targetId: asset._id,
      details: { fileName: asset.fileName },
    });
    await emitWebhookEvent(ctx, {
      environment: await environmentOf(ctx, asset.environmentId),
      event: "asset.delete",
      actorId: userId,
      asset: { id: asset._id, fileName: asset.fileName, mimeType: asset.mimeType },
    });
    // Change feed (lib/changes.ts).
    await recordAssetChange(ctx, {
      environmentId: asset.environmentId,
      assetId: asset._id,
      action: "delete",
    });
    return null;
  },
});
