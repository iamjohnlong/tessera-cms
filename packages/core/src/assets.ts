import { v } from "convex/values";

/**
 * Assets: uploaded files. This module holds what the backend, the Studio and the APIs share: how
 * MIME types are matched and grouped, and reading an image's size from its bytes.
 */

/** `type/subtype` or `type/*`, lowercase. */
export const MIME_PATTERN = /^[a-z]+\/(\*|[a-z0-9][a-z0-9.+-]*)$/;

/** Whether `mimeType` is allowed by `patterns` (no patterns: anything is). */
export function mimeAllowed(patterns: readonly string[] | undefined, mimeType: string): boolean {
  if (!patterns || patterns.length === 0) return true;
  const type = mimeType.toLowerCase();
  return patterns.some((pattern) =>
    pattern.endsWith("/*") ? type.startsWith(pattern.slice(0, -1)) : type === pattern,
  );
}

export const ASSET_KINDS = ["image", "video", "audio", "document", "other"] as const;
export type AssetKind = (typeof ASSET_KINDS)[number];

const DOCUMENT_TYPES: Record<string, true> = {
  "application/pdf": true,
  "application/msword": true,
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": true,
  "application/vnd.ms-excel": true,
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": true,
  "application/vnd.ms-powerpoint": true,
  "application/vnd.openxmlformats-officedocument.presentationml.presentation": true,
  "text/plain": true,
  "text/csv": true,
  "text/markdown": true,
};

/** The group a MIME type belongs to, for filtering the library. */
export function assetKind(mimeType: string): AssetKind {
  const type = mimeType.toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  return DOCUMENT_TYPES[type] ? "document" : "other";
}

export interface ImageSize {
  width: number;
  height: number;
}

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

function pngSize(bytes: Uint8Array, view: DataView): ImageSize | null {
  if (bytes.length < 24 || ascii(bytes, 12, 4) !== "IHDR") return null;
  return { width: view.getUint32(16), height: view.getUint32(20) };
}

function gifSize(view: DataView): ImageSize | null {
  if (view.byteLength < 10) return null;
  return { width: view.getUint16(6, true), height: view.getUint16(8, true) };
}

function webpSize(bytes: Uint8Array, view: DataView): ImageSize | null {
  if (bytes.length < 30) return null;
  const chunk = ascii(bytes, 12, 4);
  if (chunk === "VP8X") {
    const width = 1 + (view.getUint16(24, true) | (view.getUint8(26) << 16));
    const height = 1 + (view.getUint16(27, true) | (view.getUint8(29) << 16));
    return { width, height };
  }
  if (chunk === "VP8L") {
    const bits = view.getUint32(21, true);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (chunk === "VP8 ") {
    return { width: view.getUint16(26, true) & 0x3fff, height: view.getUint16(28, true) & 0x3fff };
  }
  return null;
}

/** EXIF orientation 5–8 rotates the picture a quarter turn, swapping width and height. */
function jpegOrientation(bytes: Uint8Array, view: DataView, start: number, end: number): number {
  if (ascii(bytes, start, 4) !== "Exif") return 1;
  const tiff = start + 6;
  const little = ascii(bytes, tiff, 2) === "II";
  const ifd = tiff + view.getUint32(tiff + 4, little);
  if (ifd + 2 > end) return 1;
  const count = view.getUint16(ifd, little);
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > end) break;
    if (view.getUint16(entry, little) === 0x0112) return view.getUint16(entry + 8, little);
  }
  return 1;
}

function jpegSize(bytes: Uint8Array, view: DataView): ImageSize | null {
  let offset = 2;
  let orientation = 1;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = view.getUint8(offset + 1);
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    const length = view.getUint16(offset + 2);
    if (marker === 0xe1) {
      orientation = jpegOrientation(bytes, view, offset + 4, offset + 2 + length);
    }
    // Start-of-frame markers, except the ones that aren't frames (DHT, JPG, DAC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      const height = view.getUint16(offset + 5);
      const width = view.getUint16(offset + 7);
      return orientation >= 5 && orientation <= 8
        ? { width: height, height: width }
        : { width, height };
    }
    offset += 2 + length;
  }
  return null;
}

/** AVIF and HEIC keep the size in an `ispe` box. */
function ispeSize(bytes: Uint8Array, view: DataView): ImageSize | null {
  for (let i = 4; i + 16 <= bytes.length; i++) {
    if (bytes[i] === 0x69 && ascii(bytes, i, 4) === "ispe") {
      return { width: view.getUint32(i + 8), height: view.getUint32(i + 12) };
    }
  }
  return null;
}

function svgSize(bytes: Uint8Array): ImageSize | null {
  const text = new TextDecoder().decode(bytes.subarray(0, 4096));
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0];
  if (!tag) return null;
  const attribute = (name: string) => {
    const value = new RegExp(`\\s${name}\\s*=\\s*["']([^"']+)["']`, "i").exec(tag)?.[1];
    return value && /^\s*[\d.]+(px)?\s*$/.test(value) ? Number.parseFloat(value) : undefined;
  };
  const width = attribute("width");
  const height = attribute("height");
  if (width && height) return { width: Math.round(width), height: Math.round(height) };
  const viewBox = /\sviewBox\s*=\s*["']([^"']+)["']/i
    .exec(tag)?.[1]
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  const [, , boxWidth = Number.NaN, boxHeight = Number.NaN] = viewBox ?? [];
  if (Number.isFinite(boxWidth) && Number.isFinite(boxHeight)) {
    return { width: Math.round(boxWidth), height: Math.round(boxHeight) };
  }
  return null;
}

/**
 * An image's width and height from its first bytes, for PNG, JPEG (honoring EXIF rotation),
 * GIF, WebP, AVIF/HEIC and SVG; null for anything else or a truncated header.
 */
export function imageSize(bytes: Uint8Array): ImageSize | null {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  try {
    if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") return pngSize(bytes, view);
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return jpegSize(bytes, view);
    if (ascii(bytes, 0, 3) === "GIF") return gifSize(view);
    if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP")
      return webpSize(bytes, view);
    if (ascii(bytes, 4, 4) === "ftyp") return ispeSize(bytes, view);
    return svgSize(bytes);
  } catch {
    // A header that ends early reads past the buffer.
    return null;
  }
}

export const assetKindV = v.union(
  v.literal("image"),
  v.literal("video"),
  v.literal("audio"),
  v.literal("document"),
  v.literal("other"),
);
export const focalPointV = v.object({ x: v.number(), y: v.number() });
