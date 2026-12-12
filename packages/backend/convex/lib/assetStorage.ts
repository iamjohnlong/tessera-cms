import { GetObjectCommand, PutObjectCommand, UploadPartCommand } from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";
import { R2 } from "@convex-dev/r2";
import { sha256 } from "@noble/hashes/sha2.js";
import {
  MULTIPART_MIN_PART_BYTES,
  MULTIPART_PART_BYTES,
  MULTIPART_THRESHOLD_BYTES,
  multipartPartSize,
} from "@tessera-cms/core";
import { type Infer, v } from "convex/values";
import { components } from "../_generated/api";
import type { Id } from "../_generated/dataModel";
import type { ActionCtx, MutationCtx, QueryCtx } from "../_generated/server";
import type { StorageBackend } from "./assetStorageSchema";
import { contentDisposition, isInlineSafe } from "./fileHeaders";
import {
  abortMultipartUpload,
  completeMultipartUpload,
  copyObject,
  createMultipartUpload,
  listUploadParts,
  uploadPart,
  uploadPartCopy,
} from "./s3Multipart";

/**
 * Where asset files live (AST-01, docs/ASSETS.md): Convex file storage, or a Cloudflare R2 (or
 * any S3-compatible) bucket through the R2 component. Every asset file operation goes through
 * here: upload, reading, URLs, replacing, deleting, moving between storages.
 *
 * - The deployment picks where new files go: `TESSERA_ASSET_STORAGE=r2` with the R2 component's
 *   `R2_BUCKET`, `R2_ENDPOINT`, `R2_ACCESS_KEY_ID` and `R2_SECRET_ACCESS_KEY`; Convex storage
 *   otherwise. Each file keeps a reference to where it is (`storageId` or `objectKey`), so both
 *   kinds are served side by side and `assetMigration` moves them.
 * - Objects are never changed in place: a replaced file, a file without its location and a moved
 *   file are new objects. Rows that point at the same object (environment and project clones)
 *   share it; it's deleted with the last row using it.
 * - R2 URLs are presigned GETs. Their signing time is rounded down to a 10-minute window, so
 *   reactive queries give the same URL for a while instead of reloading images on every change.
 */

export const assetFileRefV = v.union(
  v.object({ storageId: v.id("_storage") }),
  v.object({ objectKey: v.string() }),
);
export type AssetFileRef = Infer<typeof assetFileRefV>;

/** A stored file with what the library records about it. `sha256` is base64, as Convex keeps it. */
export const storedFileV = v.object({
  ref: assetFileRefV,
  size: v.number(),
  sha256: v.string(),
  contentType: v.string(),
});
export type StoredFile = Infer<typeof storedFileV>;

let current: { credentials: string; client: R2 } | null = null;

/**
 * The R2 component's client for the current credentials, made when first used: deployments
 * without R2 never build one, and a change of credentials gets a new one.
 */
export function r2(): R2 {
  const credentials = [
    process.env.R2_BUCKET,
    process.env.R2_ENDPOINT,
    process.env.R2_ACCESS_KEY_ID,
    process.env.R2_SECRET_ACCESS_KEY,
  ].join("\n");
  if (current?.credentials !== credentials) {
    current = { credentials, client: new R2(components.r2) };
  }
  return current.client;
}

const MiB = 1024 * 1024;
/** Largest file kept in Convex storage. */
export const CONVEX_MAX_ASSET_BYTES = 100 * MiB;
/** Largest file kept in R2 unless `TESSERA_ASSET_MAX_BYTES` says otherwise. */
const R2_DEFAULT_MAX_BYTES = 5 * 1024 * MiB;
/** Presigned URLs are signed as of the start of a window this long (seconds). */
const SIGNING_WINDOW_SECONDS = 600;
/** The longest a presigned URL may live (S3's limit). */
const MAX_PRESIGN_SECONDS = 7 * 24 * 3600;
/** Parts copied server-side when a file's start is rewritten. */
const COPY_PART_BYTES = 1024 * MiB;

/** Whether the R2 component's credentials are all set. */
export function r2Configured(): boolean {
  return Boolean(
    process.env.R2_BUCKET &&
      process.env.R2_ENDPOINT &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY,
  );
}

/** Where new files go: R2 when chosen and configured, Convex storage otherwise. */
export function defaultBackend(): StorageBackend {
  return process.env.TESSERA_ASSET_STORAGE === "r2" && r2Configured() ? "r2" : "convex";
}

/** Largest file a storage takes. */
export function maxAssetBytes(backend: StorageBackend): number {
  if (backend === "convex") return CONVEX_MAX_ASSET_BYTES;
  const configured = Number(process.env.TESSERA_ASSET_MAX_BYTES);
  return Number.isInteger(configured) && configured > 0 ? configured : R2_DEFAULT_MAX_BYTES;
}

/** Files larger than this upload to R2 in parts. */
export function multipartThreshold(): number {
  const configured = Number(process.env.TESSERA_MULTIPART_THRESHOLD_BYTES);
  return Number.isInteger(configured) && configured >= MULTIPART_MIN_PART_BYTES
    ? configured
    : MULTIPART_THRESHOLD_BYTES;
}

/** The part size of a multipart upload of `size` bytes (`TESSERA_MULTIPART_PART_BYTES`, ≥ 5 MiB). */
export function partSizeFor(size: number): number {
  const configured = Number(process.env.TESSERA_MULTIPART_PART_BYTES);
  return multipartPartSize(
    size,
    Number.isInteger(configured) && configured >= MULTIPART_MIN_PART_BYTES
      ? configured
      : MULTIPART_PART_BYTES,
  );
}

/** The public base URL of the bucket (an R2 custom domain), for public assets; optional. */
const publicBaseUrl = () => process.env.R2_PUBLIC_URL?.replace(/\/+$/, "") || null;

/** A row's file: its R2 object, or its Convex storage file. */
export function fileRefOf(row: {
  storageId?: Id<"_storage"> | undefined;
  objectKey?: string | undefined;
}): AssetFileRef {
  if (row.objectKey !== undefined) return { objectKey: row.objectKey };
  if (row.storageId !== undefined) return { storageId: row.storageId };
  throw new Error("An asset file without a storage reference");
}

export const backendOf = (ref: AssetFileRef): StorageBackend =>
  "objectKey" in ref ? "r2" : "convex";

/** The row fields of a reference; the other kind is cleared. */
export const refFields = (ref: AssetFileRef) =>
  "objectKey" in ref
    ? { objectKey: ref.objectKey, storageId: undefined }
    : { storageId: ref.storageId, objectKey: undefined };

export const sameRef = (a: AssetFileRef, b: AssetFileRef) =>
  "objectKey" in a
    ? "objectKey" in b && a.objectKey === b.objectKey
    : "storageId" in b && a.storageId === b.storageId;

/** A new object key: a random folder with the file's name, so public URLs read well. */
export function newObjectKey(fileName: string): string {
  const name =
    fileName
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/^[-.]+|-+$/g, "")
      .slice(-100) || "file";
  return `assets/${crypto.randomUUID()}/${name}`;
}

const bucket = () => r2().config.bucket;

/** Presign options: signed as of the current window, so repeated reads give the same URL. */
function presignOptions(ttlSeconds: number) {
  const window = SIGNING_WINDOW_SECONDS * 1000;
  return {
    expiresIn: Math.min(ttlSeconds + SIGNING_WINDOW_SECONDS, MAX_PRESIGN_SECONDS),
    signingDate: new Date(Math.floor(Date.now() / window) * window),
  };
}

/** A presigned GET of an object, valid at least `ttlSeconds`; `inline` names the file. */
async function objectUrl(
  objectKey: string,
  ttlSeconds: number,
  inline?: { fileName: string; mimeType: string },
): Promise<string> {
  return await getSignedUrl(
    r2().client,
    new GetObjectCommand({
      Bucket: bucket(),
      Key: objectKey,
      // Inline (and typed) only for safe types; anything else downloads (lib/assetUrls.ts).
      ...(inline
        ? {
            ...(isInlineSafe(inline.mimeType) ? { ResponseContentType: inline.mimeType } : {}),
            ResponseContentDisposition: contentDisposition(inline.mimeType, inline.fileName),
          }
        : {}),
    }),
    presignOptions(ttlSeconds),
  );
}

/**
 * A URL to read a file, valid at least `ttlSeconds` (R2; Convex storage URLs don't expire).
 * `inline` names the file for browsers. `public` uses the bucket's public URL when one is set.
 */
export async function fileUrl(
  ctx: Pick<QueryCtx, "storage">,
  ref: AssetFileRef,
  options: {
    ttlSeconds?: number;
    inline?: { fileName: string; mimeType: string };
    public?: boolean;
  } = {},
): Promise<string | null> {
  if ("storageId" in ref) return await ctx.storage.getUrl(ref.storageId);
  const base = options.public ? publicBaseUrl() : null;
  if (base) return `${base}/${ref.objectKey.split("/").map(encodeURIComponent).join("/")}`;
  return await objectUrl(ref.objectKey, options.ttlSeconds ?? 3600, options.inline);
}

/** How long a presigned upload URL (whole file or part) can be started: 5 minutes. */
const UPLOAD_URL_SECONDS = 300;

/**
 * A presigned PUT for a whole file of exactly `file.size` bytes and `file.contentType`, both
 * signed in, valid 5 minutes. The client must send that Content-Type. `finish` copies the
 * object to a key no URL points at (assetUploads.ts), so the URL can't change a committed file.
 */
export async function presignPut(
  objectKey: string,
  file: { size: number; contentType: string },
): Promise<string> {
  return await getSignedUrl(
    r2().client,
    new PutObjectCommand({
      Bucket: bucket(),
      Key: objectKey,
      ContentLength: file.size,
      ContentType: file.contentType,
    }),
    { expiresIn: UPLOAD_URL_SECONDS, signableHeaders: new Set(["content-length", "content-type"]) },
  );
}

/**
 * Presigned URLs for parts of a multipart upload, each signed with its exact size, valid 5
 * minutes (the Studio asks for a part's URL right before sending it). Completing the upload
 * ends it, so part URLs can't change the finished object.
 */
export async function presignParts(
  objectKey: string,
  multipartId: string,
  parts: readonly { partNumber: number; size: number }[],
): Promise<{ partNumber: number; url: string }[]> {
  return await Promise.all(
    parts.map(async ({ partNumber, size }) => ({
      partNumber,
      url: await getSignedUrl(
        r2().client,
        new UploadPartCommand({
          Bucket: bucket(),
          Key: objectKey,
          UploadId: multipartId,
          PartNumber: partNumber,
          ContentLength: size,
        }),
        { expiresIn: UPLOAD_URL_SECONDS, signableHeaders: new Set(["content-length"]) },
      ),
    })),
  );
}

/** Copies an object of the bucket to `destinationKey` (server-side) and deletes the source. */
export async function moveObject(
  ctx: ActionCtx,
  sourceKey: string,
  destinationKey: string,
): Promise<void> {
  await copyObject(sourceKey, destinationKey);
  await r2().deleteObject(ctx, sourceKey);
}

/** The parts a multipart upload has received so far, by number; null once it's gone. */
export async function listParts(
  objectKey: string,
  multipartId: string,
): Promise<{ partNumber: number; etag: string; size: number }[] | null> {
  try {
    return await listUploadParts(objectKey, multipartId);
  } catch (error) {
    if (error instanceof Error && error.name === "NoSuchUpload") return null;
    throw error;
  }
}

export async function abortMultipart(objectKey: string, multipartId: string): Promise<void> {
  try {
    await abortMultipartUpload(objectKey, multipartId);
  } catch (error) {
    if (!(error instanceof Error && error.name === "NoSuchUpload")) throw error;
  }
}

/** Size and type of an object that was uploaded straight to the bucket, via the component. */
export async function objectInfo(
  ctx: ActionCtx,
  objectKey: string,
): Promise<{ size: number; contentType: string } | null> {
  try {
    await r2().syncMetadata(ctx, objectKey);
  } catch {
    return null;
  }
  const metadata = await r2().getMetadata(ctx, objectKey);
  if (!metadata || metadata.size === undefined) return null;
  return { size: metadata.size, contentType: metadata.contentType ?? "application/octet-stream" };
}

const base64 = (bytes: Uint8Array) => {
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(text);
};

/** Base64 SHA-256 of bytes in memory. */
export async function sha256Base64(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  return base64(new Uint8Array(await crypto.subtle.digest("SHA-256", bytes)));
}

/**
 * Base64 SHA-256 and size of an R2 object, read as a stream (a file of gigabytes never sits in
 * memory). The server computes it rather than trusting the uploader's.
 */
export async function hashObject(objectKey: string): Promise<{ sha256: string; size: number }> {
  const response = await fetch(await objectUrl(objectKey, 3600));
  if (!response.ok || !response.body) {
    throw new Error(`Reading the object failed (${response.status})`);
  }
  const hash = sha256.create();
  let size = 0;
  const reader = response.body.getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    hash.update(value);
    size += value.length;
  }
  return { sha256: base64(hash.digest()), size };
}

/** The first `bytes` bytes of a file (all of it without a count); null when it's gone. */
export async function readFile(
  ctx: ActionCtx,
  ref: AssetFileRef,
  bytes?: number,
): Promise<Uint8Array<ArrayBuffer> | null> {
  if ("storageId" in ref) {
    const blob = await ctx.storage.get(ref.storageId);
    if (!blob) return null;
    return new Uint8Array(await (bytes ? blob.slice(0, bytes) : blob).arrayBuffer());
  }
  const url = await objectUrl(ref.objectKey, 3600);
  const response = await fetch(url, bytes ? { headers: { Range: `bytes=0-${bytes - 1}` } } : {});
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Reading the file failed (${response.status})`);
  const data = new Uint8Array(await response.arrayBuffer());
  return bytes && data.length > bytes ? data.slice(0, bytes) : data;
}

/**
 * Copies a file into the other storage without holding it in memory (actions have 64 MB): the
 * Convex blob is PUT to a presigned URL, the bucket's answer body is stored in Convex. The bytes
 * don't change, so the file's size and SHA-256 stay as recorded. Null when it's gone.
 */
export async function copyFile(
  ctx: ActionCtx,
  ref: AssetFileRef,
  file: { fileName: string; mimeType: string },
): Promise<AssetFileRef | null> {
  if ("storageId" in ref) {
    const blob = await ctx.storage.get(ref.storageId);
    if (!blob) return null;
    const objectKey = newObjectKey(file.fileName);
    const response = await fetch(
      await presignPut(objectKey, { size: blob.size, contentType: file.mimeType }),
      {
        method: "PUT",
        headers: { "Content-Type": file.mimeType },
        body: blob,
      },
    );
    if (!response.ok) throw new Error(`The bucket answered ${response.status}`);
    await r2().syncMetadata(ctx, objectKey);
    return { objectKey };
  }
  const response = await fetch(await objectUrl(ref.objectKey, 3600));
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`Reading the file failed (${response.status})`);
  return { storageId: await ctx.storage.store(await response.blob()) };
}

/** Stores bytes as a new file in `backend` (the deployment's default without). */
export async function storeFile(
  ctx: ActionCtx,
  data: Uint8Array<ArrayBuffer>,
  options: { fileName: string; contentType: string; backend?: StorageBackend },
): Promise<StoredFile> {
  const backend = options.backend ?? defaultBackend();
  const sha = await sha256Base64(data);
  const contentType = options.contentType || "application/octet-stream";
  if (backend === "convex") {
    const storageId = await ctx.storage.store(new Blob([data], { type: contentType }));
    return { ref: { storageId }, size: data.length, sha256: sha, contentType };
  }
  const objectKey = await r2().store(ctx, data, {
    key: newObjectKey(options.fileName),
    type: contentType,
  });
  return { ref: { objectKey }, size: data.length, sha256: sha, contentType };
}

/** What Convex storage knows of an uploaded file; null when there's no such upload. */
export async function convexUpload(
  ctx: QueryCtx,
  storageId: Id<"_storage">,
): Promise<StoredFile | null> {
  const file = await ctx.db.system.get("_storage", storageId);
  if (!file) return null;
  return {
    ref: { storageId },
    size: file.size,
    sha256: file.sha256,
    contentType: file.contentType ?? "application/octet-stream",
  };
}

/** Deletes a file now (Convex) or through the component's retried deletion (R2). */
export async function deleteFile(ctx: MutationCtx | ActionCtx, ref: AssetFileRef): Promise<void> {
  if ("storageId" in ref) await ctx.storage.delete(ref.storageId);
  else await r2().deleteObject(ctx, ref.objectKey);
}

/**
 * Deletes a file unless an asset row still uses it: cloned environments and projects share
 * their source's files (convex/environmentClones.ts, convex/projectClones.ts).
 */
export async function deleteFileIfUnused(ctx: MutationCtx, ref: AssetFileRef): Promise<void> {
  const other =
    "storageId" in ref
      ? await ctx.db
          .query("assets")
          .withIndex("by_storage", (q) => q.eq("storageId", ref.storageId))
          .first()
      : await ctx.db
          .query("assets")
          .withIndex("by_object", (q) => q.eq("objectKey", ref.objectKey))
          .first();
  if (!other) await deleteFile(ctx, ref);
}

/**
 * A copy of a file whose first bytes are `head` instead (the location removed from a photo):
 * a new file, so rows sharing the old one keep it. Large R2 objects aren't downloaded: the new
 * start is uploaded as the first part and the rest is copied inside the bucket.
 */
export async function replaceHead(
  ctx: ActionCtx,
  ref: AssetFileRef,
  file: { size: number; contentType: string; fileName: string },
  head: Uint8Array<ArrayBuffer>,
): Promise<StoredFile | null> {
  if ("storageId" in ref || file.size <= Math.max(MULTIPART_MIN_PART_BYTES, head.length)) {
    const whole = await readFile(ctx, ref);
    if (!whole) return null;
    whole.set(head, 0);
    return await storeFile(ctx, whole, { ...file, backend: backendOf(ref) });
  }
  const first = await readFile(ctx, ref, Math.max(MULTIPART_MIN_PART_BYTES, head.length));
  if (!first) return null;
  first.set(head, 0);
  const objectKey = newObjectKey(file.fileName);
  const multipartId = await createMultipartUpload(objectKey, file.contentType);
  try {
    const parts = [{ partNumber: 1, etag: await uploadPart(objectKey, multipartId, 1, first) }];
    for (let start = first.length; start < file.size; start += COPY_PART_BYTES) {
      const end = Math.min(start + COPY_PART_BYTES, file.size) - 1;
      const partNumber = parts.length + 1;
      parts.push({
        partNumber,
        etag: await uploadPartCopy(objectKey, multipartId, partNumber, {
          key: ref.objectKey,
          start,
          end,
        }),
      });
    }
    await completeMultipartUpload(objectKey, multipartId, parts);
  } catch (error) {
    await abortMultipart(objectKey, multipartId);
    throw error;
  }
  await r2().syncMetadata(ctx, objectKey);
  const { sha256: sha, size } = await hashObject(objectKey);
  return { ref: { objectKey }, size, sha256: sha, contentType: file.contentType };
}
