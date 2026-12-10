import { v } from "convex/values";
import { internalQuery } from "./_generated/server";
import { fileRefOf, fileUrl } from "./lib/assetStorage";
import {
  decodeTransform,
  fileWithheld,
  isPubliclyServable,
  oversizeTransforms,
  privateTransformUrl,
  transformSourceProblemOf,
  verifySignedRequest,
} from "./lib/assetUrls";

/**
 * What the asset file routes serve (lib/assetsHttp.ts, docs/ASSETS.md): the current file of a
 * public asset behind its stable URL, and any asset's file behind a valid signed URL. Files in
 * R2 are served by the bucket through presigned URLs; Convex storage files are streamed.
 */

/** How long the presigned URL a signed request redirects to lives, at most (seconds). */
const SIGNED_REDIRECT_SECONDS = 300;

/**
 * Where a publicly served asset's current file is: its storage URL, or a presigned R2 URL (an
 * hour; the redirect is cached five minutes). Null for others. `projectId` and `size` meter the
 * bandwidth (convex/usage.ts).
 */
export const publicFile = internalQuery({
  args: { assetId: v.string() },
  returns: v.union(
    v.object({
      kind: v.literal("file"),
      url: v.string(),
      projectId: v.id("projects"),
      size: v.number(),
    }),
    /** An image whose location check hasn't finished (or failed): not served yet. */
    v.object({ kind: v.literal("withheld"), failed: v.boolean() }),
    v.null(),
  ),
  handler: async (ctx, args) => {
    const assetId = ctx.db.normalizeId("assets", args.assetId);
    const asset = assetId ? await ctx.db.get(assetId) : null;
    if (!asset || !(await isPubliclyServable(ctx, asset))) return null;
    if (fileWithheld(asset)) {
      return { kind: "withheld" as const, failed: asset.locationCheck === "failed" };
    }
    const url = await fileUrl(ctx, fileRefOf(asset), {
      public: true,
      inline: { fileName: asset.fileName, mimeType: asset.mimeType },
    });
    return url
      ? { kind: "file" as const, url, projectId: asset.projectId, size: asset.size }
      : null;
  },
});

/**
 * The file a signed URL grants: a Convex storage file to stream, or where to redirect (imgproxy
 * for a transform, a short-lived presigned URL for an R2 file); null if invalid. A transform of
 * an original over the size limits gives the original with `note` saying why, or `refused`.
 * `now` comes from the request, so a cached result can't outlive the expiry.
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
      note: v.optional(v.string()),
    }),
    v.object({
      kind: v.literal("redirect"),
      url: v.string(),
      projectId: v.id("projects"),
      size: v.number(),
      note: v.optional(v.string()),
    }),
    v.object({ kind: v.literal("refused"), message: v.string() }),
    v.object({ kind: v.literal("withheld"), failed: v.boolean() }),
  ),
  handler: async (ctx, args) => {
    const asset = await verifySignedRequest(ctx, args);
    if (!asset) return null;
    if (fileWithheld(asset)) {
      return { kind: "withheld" as const, failed: asset.locationCheck === "failed" };
    }
    let note: string | undefined;
    if (args.transform) {
      const transform = decodeTransform(args.transform);
      if (!transform) return null;
      const tooLarge = transformSourceProblemOf(asset);
      if (tooLarge && oversizeTransforms() === "refuse") {
        return { kind: "refused" as const, message: tooLarge };
      }
      if (tooLarge) note = tooLarge;
      const url = await privateTransformUrl(ctx, asset, transform);
      if (url) {
        return { kind: "redirect" as const, url, projectId: asset.projectId, size: 0 };
      }
    }
    const ref = fileRefOf(asset);
    if ("objectKey" in ref) {
      const remaining = Math.floor((Number(args.expires) * 1000 - args.now) / 1000);
      const url = await fileUrl(ctx, ref, {
        ttlSeconds: Math.max(1, Math.min(remaining, SIGNED_REDIRECT_SECONDS)),
        inline: { fileName: asset.fileName, mimeType: asset.mimeType },
      });
      if (!url) return null;
      return {
        kind: "redirect" as const,
        url,
        projectId: asset.projectId,
        size: asset.size,
        ...(note ? { note } : {}),
      };
    }
    return {
      kind: "file" as const,
      storageId: ref.storageId,
      mimeType: asset.mimeType,
      fileName: asset.fileName,
      projectId: asset.projectId,
      ...(note ? { note } : {}),
    };
  },
});
