import {
  type ImageTransform,
  type RichTextAsset,
  type RichTextNode,
  richTextAssetIds,
} from "@tessera-cms/core";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
  assetFileUrl,
  fileWithheld,
  imgproxySettings,
  isPubliclyServable,
  transformSourceProblemOf,
} from "./assetUrls";

/**
 * The assets rich text embeds (docs/RICH-TEXT.md), as the Content API serves them: the field's
 * `assets`, and the `img` tags its `html` and `markdown` render.
 */

/** Widths `srcSet` offers by default, in pixels; never wider than the image. */
export const SRCSET_WIDTHS = [480, 768, 1080, 1440, 1920] as const;

/**
 * The embedded assets of a document that exist in the environment, in document order. Tokenless
 * reads (`publicRead`) leave out private assets, as asset fields do (lib/assetUrls.ts), and
 * files held back for their location check are left out for everyone.
 */
export async function embeddedAssets(
  ctx: QueryCtx,
  environmentId: Doc<"environments">["_id"],
  document: RichTextNode,
  publicRead: boolean,
): Promise<Doc<"assets">[]> {
  const rows = await Promise.all(
    richTextAssetIds(document).map(async (id) => {
      const assetId = ctx.db.normalizeId("assets", id);
      const asset = assetId ? await ctx.db.get(assetId) : null;
      if (!asset || asset.environmentId !== environmentId || fileWithheld(asset)) return null;
      if (publicRead && !(await isPubliclyServable(ctx, asset))) return null;
      return asset;
    }),
  );
  return rows.filter((asset) => asset !== null);
}

/**
 * Resized candidates of an image for a `srcset` attribute (`<url> 480w, …`), each `transform`
 * at one of `widths` (heights scale along); null when the deployment doesn't resize images
 * (no imgproxy) or the file isn't a resizable image.
 */
export async function assetSrcSet(
  ctx: QueryCtx,
  asset: Doc<"assets">,
  options: { publicRead: boolean; widths?: readonly number[]; transform?: ImageTransform },
): Promise<string | null> {
  // No resizing: no imgproxy, not a raster image, or too large a source (AST-03).
  if (
    !imgproxySettings() ||
    asset.kind !== "image" ||
    asset.mimeType === "image/svg+xml" ||
    transformSourceProblemOf(asset) ||
    // A file held back for its location check is never served (lib/assetUrls.ts).
    fileWithheld(asset)
  ) {
    return null;
  }
  const base = options.transform ?? {};
  const widths = [...new Set(options.widths ?? SRCSET_WIDTHS)]
    .filter(
      (width) => Number.isInteger(width) && width > 0 && (!asset.width || width <= asset.width),
    )
    .sort((a, b) => a - b);
  if (widths.length === 0) return null;
  const candidates = await Promise.all(
    widths.map(async (width) => {
      const height =
        base.width && base.height ? Math.round((base.height * width) / base.width) : undefined;
      const url = await assetFileUrl(ctx, asset, {
        publicRead: options.publicRead,
        transform: { ...base, width, ...(height ? { height } : {}) },
      });
      return url ? `${url} ${width}w` : null;
    }),
  );
  const found = candidates.filter((candidate) => candidate !== null);
  return found.length > 0 ? found.join(", ") : null;
}

/** The embedded assets as the core HTML and Markdown renderers take them (`assets` option). */
export async function renderableAssets(
  ctx: QueryCtx,
  environmentId: Doc<"environments">["_id"],
  document: RichTextNode,
  publicRead: boolean,
  chain: readonly string[],
): Promise<RichTextAsset[]> {
  const assets = await embeddedAssets(ctx, environmentId, document, publicRead);
  const rendered = await Promise.all(
    assets.map(async (asset): Promise<RichTextAsset | null> => {
      const url = await assetFileUrl(ctx, asset, { publicRead });
      if (!url) return null;
      return {
        id: asset._id,
        url,
        mimeType: asset.mimeType,
        fileName: asset.fileName,
        alt: chain.map((code) => asset.alt[code]).find((text) => text !== undefined) ?? null,
        width: asset.width ?? null,
        height: asset.height ?? null,
        srcSet: await assetSrcSet(ctx, asset, { publicRead }),
      };
    }),
  );
  return rendered.filter((asset) => asset !== null);
}
