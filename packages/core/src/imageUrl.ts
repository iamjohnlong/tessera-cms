/**
 * Image transforms through imgproxy (https://imgproxy.net): resize, crop around a focal point,
 * convert, compress, scale for high-density screens and blur, with signed URLs so nobody else
 * can ask the server for arbitrary sizes.
 */

export const IMAGE_FITS = ["cover", "contain", "stretch"] as const;
export const IMAGE_FORMATS = ["webp", "avif", "jpg", "png"] as const;

export interface ImageTransform {
  width?: number | undefined;
  height?: number | undefined;
  /** cover: fill the box and crop (around the focal point); contain: fit inside; stretch. */
  fit?: (typeof IMAGE_FITS)[number] | undefined;
  format?: (typeof IMAGE_FORMATS)[number] | undefined;
  /** 1–100. */
  quality?: number | undefined;
  /** Device pixel ratio, 1–4: multiplies width and height. */
  dpr?: number | undefined;
  /** Gaussian blur sigma, 0.1–100. */
  blur?: number | undefined;
}

export interface FocalPoint {
  /** 0 (left) to 1 (right). */
  x: number;
  /** 0 (top) to 1 (bottom). */
  y: number;
}

export interface ImgproxyConfig {
  /** Where imgproxy runs, e.g. `https://img.example.com`. */
  baseUrl: string;
  /** Hex-encoded key and salt, as set on imgproxy (`IMGPROXY_KEY`, `IMGPROXY_SALT`). */
  key: string;
  salt: string;
}

const MAX_DIMENSION = 8192;

/** Why a transform can't be used, or null. */
export function checkTransform(transform: ImageTransform): string | null {
  for (const name of ["width", "height"] as const) {
    const value = transform[name];
    if (value !== undefined && (!Number.isInteger(value) || value < 1 || value > MAX_DIMENSION)) {
      return `${name} must be a whole number from 1 to ${MAX_DIMENSION}`;
    }
  }
  const { quality, dpr, blur } = transform;
  if (quality !== undefined && (!Number.isInteger(quality) || quality < 1 || quality > 100)) {
    return "quality must be a whole number from 1 to 100";
  }
  if (dpr !== undefined && !(dpr >= 1 && dpr <= 4)) return "dpr must be from 1 to 4";
  if (blur !== undefined && !(blur >= 0.1 && blur <= 100)) return "blur must be from 0.1 to 100";
  return null;
}

const RESIZE_TYPES: Record<(typeof IMAGE_FITS)[number], string> = {
  cover: "fill",
  contain: "fit",
  stretch: "force",
};

const base64Url = (bytes: Uint8Array) =>
  btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

const round = (value: number) => Math.round(value * 1000) / 1000;

/** The path imgproxy processes: options, then the base64url-encoded source and the format. */
export function imgproxyPath(
  sourceUrl: string,
  transform: ImageTransform,
  focalPoint?: FocalPoint | null,
): string {
  const fit = transform.fit ?? "cover";
  const options: string[] = [];
  if (transform.width !== undefined || transform.height !== undefined) {
    options.push(`rs:${RESIZE_TYPES[fit]}:${transform.width ?? 0}:${transform.height ?? 0}:0`);
    if (fit === "cover" && focalPoint) {
      options.push(`g:fp:${round(focalPoint.x)}:${round(focalPoint.y)}`);
    }
  }
  if (transform.quality !== undefined) options.push(`q:${transform.quality}`);
  if (transform.dpr !== undefined) options.push(`dpr:${round(transform.dpr)}`);
  if (transform.blur !== undefined) options.push(`bl:${round(transform.blur)}`);
  const source = base64Url(new TextEncoder().encode(sourceUrl));
  const extension = transform.format ? `.${transform.format}` : "";
  return `/${options.join("/")}${options.length > 0 ? "/" : ""}${source}${extension}`;
}

const hexBytes = (hex: string) =>
  new Uint8Array((hex.match(/[0-9a-f]{2}/gi) ?? []).map((pair) => Number.parseInt(pair, 16)));

/** The full imgproxy URL for `path`, signed with the key and salt. */
export async function signImgproxyPath(config: ImgproxyConfig, path: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    hexBytes(config.key),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const salt = hexBytes(config.salt);
  const message = new Uint8Array([...salt, ...new TextEncoder().encode(path)]);
  const signature = new Uint8Array(await crypto.subtle.sign("HMAC", key, message));
  return `${config.baseUrl.replace(/\/$/, "")}/${base64Url(signature)}${path}`;
}

/** The largest originals image transforms take (AST-03); 0 turns a limit off. */
export interface TransformSourceLimits {
  /** Width × height, in millions of pixels. */
  maxMegapixels: number;
  /** File size in bytes. */
  maxBytes: number;
}

/**
 * Why an original is too large to transform, or null. Decoding a huge image costs the image
 * server memory and time for every size asked of it, so originals over the limits are served as
 * they are or refused (the deployment decides, docs/ASSETS.md). An image whose size isn't known
 * yet is judged by its bytes only.
 */
export function transformSourceProblem(
  source: { width?: number | undefined; height?: number | undefined; size: number },
  limits: TransformSourceLimits,
): string | null {
  const megapixels =
    source.width !== undefined && source.height !== undefined
      ? (source.width * source.height) / 1_000_000
      : 0;
  if (limits.maxMegapixels > 0 && megapixels > limits.maxMegapixels) {
    return `The image is ${Math.round(megapixels * 10) / 10} megapixels; transforms take originals up to ${limits.maxMegapixels}`;
  }
  if (limits.maxBytes > 0 && source.size > limits.maxBytes) {
    const mb = (bytes: number) => Math.round((bytes / 1024 / 1024) * 10) / 10;
    return `The image is ${mb(source.size)} MB; transforms take originals up to ${mb(limits.maxBytes)} MB`;
  }
  return null;
}
