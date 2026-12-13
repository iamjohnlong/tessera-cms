/**
 * Image URLs for the `Image` component. On Vercel (docs/STARTERS.md#deploy-to-vercel) raster
 * images go through Vercel Image Optimization (`/_vercel/image`), at the widths the build
 * configures; elsewhere they use Tessera's imgproxy candidates (the asset's `srcSet`) when the
 * deployment resizes images, else the original file. `vite.config.ts` writes the same sizes,
 * formats and cache lifetime into the Build Output API config.
 */

/** The widths Vercel resizes to: `/_vercel/image` refuses any other `w`. */
export const IMAGE_SIZES = [320, 480, 640, 768, 1024, 1280, 1536, 1920] as const;
/** The quality every optimized image is requested at. */
export const IMAGE_QUALITY = 75;
/** Output formats, best first: Vercel picks the first one the browser accepts. */
export const IMAGE_FORMATS = ["image/avif", "image/webp"] as const;
/** How long Vercel keeps an optimized image, in seconds, unless the source says longer. */
export const IMAGE_MINIMUM_CACHE_TTL = 60 * 60 * 24 * 31;

/** Source formats the optimizer resizes. SVG and every other file is used as is. */
const RASTER_TYPES: Record<string, true> = {
  "image/jpeg": true,
  "image/png": true,
  "image/webp": true,
  "image/avif": true,
  "image/gif": true,
};
const RASTER_EXTENSIONS = /\.(jpe?g|png|webp|avif|gif)$/i;

/** An image as the API returns it: its stable URL, and what's known about the file. */
export interface ImageSource {
  url: string;
  mimeType?: string | null;
  /** The original's width in pixels: no candidate is wider. */
  width?: number | null;
  /** Tessera's resized candidates (`<url> 480w, …`), when the deployment runs imgproxy. */
  srcSet?: string | null;
}

/** Where the site runs on Vercel: the hosts whose images the optimizer may fetch. */
export interface VercelImages {
  hosts: readonly string[];
}

/** The `src` and `srcset` to render. */
export interface ImageUrls {
  src: string;
  srcset?: string;
}

/** True for files the optimizer resizes: JPEG, PNG, WebP, AVIF and GIF. */
export function isRaster(image: Pick<ImageSource, "url" | "mimeType">): boolean {
  if (image.mimeType) return RASTER_TYPES[image.mimeType.toLowerCase()] === true;
  try {
    return RASTER_EXTENSIONS.test(new URL(image.url).pathname);
  } catch {
    return false;
  }
}

/** The optimizer's URL for an image at one of `IMAGE_SIZES`. */
export const vercelImageUrl = (url: string, width: number) =>
  `/_vercel/image?url=${encodeURIComponent(url)}&w=${width}&q=${IMAGE_QUALITY}`;

function allowedHost(url: string, hosts: readonly string[]): boolean {
  try {
    return hosts.includes(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * The URLs for an image. With `vercel`, a raster image from an allowed host gets a `srcset` of
 * optimizer URLs at the configured sizes up to the original's width (the smallest size when the
 * original is narrower), and the widest as `src`. Otherwise: Tessera's `srcSet` when it has one,
 * and the original as `src`.
 */
export function imageUrls(image: ImageSource, vercel: VercelImages | null): ImageUrls {
  if (vercel && isRaster(image) && allowedHost(image.url, vercel.hosts)) {
    const fit = IMAGE_SIZES.filter((size) => !image.width || size <= image.width);
    const widths = fit.length > 0 ? fit : [IMAGE_SIZES[0]];
    return {
      src: vercelImageUrl(image.url, widths[widths.length - 1] ?? IMAGE_SIZES[0]),
      srcset: widths.map((width) => `${vercelImageUrl(image.url, width)} ${width}w`).join(", "),
    };
  }
  return image.srcSet ? { src: image.url, srcset: image.srcSet } : { src: image.url };
}

/** A focal point (0–1 on both axes) as CSS `object-position`, so crops keep the subject. */
export const objectPosition = (point: { x: number; y: number } | null | undefined) =>
  point ? `${Math.round(point.x * 1000) / 10}% ${Math.round(point.y * 1000) / 10}%` : undefined;
