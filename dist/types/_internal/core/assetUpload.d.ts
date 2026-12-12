/**
 * Uploading large files in parts (AST-01, docs/ASSETS.md): S3-style multipart uploads, which R2
 * and other S3-compatible stores take. Shared by the backend, which signs a URL per part, and the
 * Studio, which sends the parts in parallel and resumes an interrupted upload.
 */
/** The smallest part S3-compatible stores accept, except for the last one. */
export declare const MULTIPART_MIN_PART_BYTES: number;
/** The most parts one upload may have. */
export declare const MULTIPART_MAX_PARTS = 10000;
/** The part size used unless a file needs larger parts to fit in the part limit. */
export declare const MULTIPART_PART_BYTES: number;
/** Files larger than this upload in parts (unless the deployment sets another threshold). */
export declare const MULTIPART_THRESHOLD_BYTES: number;
/** The part size for a file: `preferred`, grown in whole MiB until the file fits the part limit. */
export declare function multipartPartSize(size: number, preferred?: number): number;
/** How many parts a file of `size` bytes has with parts of `partSize`. */
export declare function multipartPartCount(size: number, partSize: number): number;
