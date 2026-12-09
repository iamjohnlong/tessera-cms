import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import {
  decodeTransform,
  isPubliclyServable,
  privateTransformUrl,
  verifySignedRequest,
} from "./lib/assetUrls";

/**
 * What the asset file routes serve (lib/assetsHttp.ts, docs/ASSETS.md): the current file of a
 * public asset behind its stable URL, and any asset's file behind a valid signed URL.
 */

/**
 * The current file's storage URL of a publicly served asset; null for others. `projectId` and
 * `size` meter the bandwidth (convex/usage.ts).
 */
export const publicFile = internalQuery({
  args: { assetId: v.string() },
  returns: v.union(
    v.object({ url: v.string(), projectId: v.id("projects"), size: v.number() }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const assetId = ctx.db.normalizeId("assets", args.assetId);
    const asset = assetId ? await ctx.db.get(assetId) : null;
    if (!asset || !(await isPubliclyServable(ctx, asset))) return null;
    const url = await ctx.storage.getUrl(asset.storageId);
    return url ? { url, projectId: asset.projectId, size: asset.size } : null;
  },
});

/**
 * The file a signed URL grants (or, with a transform, where imgproxy serves it); null if
 * invalid. `now` comes from the request, so a cached result can't outlive the expiry.
 */
export const signedFile = internalQuery({
  args: {
    assetId: v.string(),
    expires: v.string(),
    sig: v.string(),
    transform: v.string(),
    now: v.number(),
  },
  returns: v.union(
    v.null(),
    v.object({
      kind: v.literal("file"),
      storageId: v.id("_storage"),
      mimeType: v.string(),
      fileName: v.string(),
      projectId: v.id("projects"),
    }),
    v.object({ kind: v.literal("redirect"), url: v.string() }),
  ),
  handler: async (ctx, args) => {
    const asset = await verifySignedRequest(ctx, args);
    if (!asset) return null;
    if (args.transform) {
      const transform = decodeTransform(args.transform);
      if (!transform) return null;
      const url = await privateTransformUrl(ctx, asset, transform);
      if (url) return { kind: "redirect" as const, url };
    }
    return {
      kind: "file" as const,
      storageId: asset.storageId,
      mimeType: asset.mimeType,
      fileName: asset.fileName,
      projectId: asset.projectId,
    };
  },
});
