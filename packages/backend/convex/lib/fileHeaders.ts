/**
 * Types a browser may show inline from an asset URL: raster images, PDF, audio and video.
 * Everything else (HTML, SVG, XML, scripts, unknown types) is served as a download, so an
 * uploaded file can't run script on the origin that serves it (docs/SECURITY.md).
 */
const INLINE_IMAGE_TYPES = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "image/avif",
]);

export function isInlineSafe(mimeType: string): boolean {
  const type = mimeType.split(";")[0]?.trim().toLowerCase() ?? "";
  return (
    INLINE_IMAGE_TYPES.has(type) ||
    type === "application/pdf" ||
    /^(audio|video)\/[a-z0-9.+-]+$/.test(type)
  );
}

/** The `Content-Disposition` for serving `fileName`: inline only for safe types. */
export function contentDisposition(mimeType: string, fileName: string): string {
  const kind = isInlineSafe(mimeType) ? "inline" : "attachment";
  return `${kind}; filename*=UTF-8''${encodeURIComponent(fileName)}`;
}

/** Headers that keep a served file from being sniffed or run as a page. */
export const SAFE_FILE_HEADERS = {
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "sandbox; default-src 'none'",
} as const;
