/**
 * Uploading large files in parts (AST-01, docs/ASSETS.md): S3-style multipart uploads, which R2
 * and other S3-compatible stores take. Shared by the backend, which signs a URL per part, and the
 * Studio, which sends the parts in parallel and resumes an interrupted upload.
 */

const MiB = 1024 * 1024;

/** The smallest part S3-compatible stores accept, except for the last one. */
export const MULTIPART_MIN_PART_BYTES = 5 * MiB;
/** The most parts one upload may have. */
export const MULTIPART_MAX_PARTS = 10_000;
/** The part size used unless a file needs larger parts to fit in the part limit. */
export const MULTIPART_PART_BYTES = 16 * MiB;
/** Files larger than this upload in parts (unless the deployment sets another threshold). */
export const MULTIPART_THRESHOLD_BYTES = 64 * MiB;

/** The part size for a file: `preferred`, grown in whole MiB until the file fits the part limit. */
export function multipartPartSize(size: number, preferred = MULTIPART_PART_BYTES): number {
  const base = Math.max(preferred, MULTIPART_MIN_PART_BYTES);
  const needed = Math.ceil(size / MULTIPART_MAX_PARTS);
  return needed <= base ? base : Math.ceil(needed / MiB) * MiB;
}

/** How many parts a file of `size` bytes has with parts of `partSize`. */
export function multipartPartCount(size: number, partSize: number): number {
  return Math.max(1, Math.ceil(size / partSize));
}
