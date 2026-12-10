import {
  assetExifV,
  assetKind,
  assetKindV,
  focalPointV,
  imageSize,
  readExif,
  stripGps,
} from "@tessera/core";
import { paginationOptsValidator, paginationResultValidator } from "convex/server";
import { type Infer, v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  action,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
  type QueryCtx,
} from "./_generated/server";
import { requirePermission } from "./lib/access";
import {
  deleteAssetFiles,
  deleteAssetRows,
  MAX_PREVIOUS_FILES,
  normalizeTag,
  searchTextOf,
  setAssetTags,
  sha256Hex,
} from "./lib/assetLibrary";
import {
  assetFileRefV,
  backendOf,
  CONVEX_MAX_ASSET_BYTES,
  convexUpload,
  defaultBackend,
  deleteFile,
  deleteFileIfUnused,
  fileRefOf,
  fileUrl,
  maxAssetBytes,
  readFile,
  refFields,
  replaceHead,
  type StoredFile,
  sameRef,
  storedFileV,
  storeFile,
} from "./lib/assetStorage";
import { storageBackendV } from "./lib/assetStorageSchema";
import { keepsLocation } from "./lib/assetStorageSettings";
import { assetVisibilityV } from "./lib/assetsSchema";
import {
  ensureSigningKey,
  fileWithheld,
  isPubliclyServable,
  signedAssetUrl,
  stableAssetUrl,
  transformSourceProblemOf,
} from "./lib/assetUrls";
import { audit } from "./lib/audit";
import { recordAssetChange } from "./lib/changes";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { emitWebhookEvent } from "./lib/webhooks";

/**
 * The asset library: files uploaded to an environment, kept in Convex file storage or an R2
 * bucket (lib/assetStorage.ts). Uploading a file that's already there (same SHA-256) returns
 * the existing asset. Image sizes and photo metadata are read from the file after upload, and
 * locations removed unless the project keeps them; the Studio sends a tiny preview, the
 * dominant color and a suggested focal point. Folders, tags, privacy and replacing files:
 * docs/ASSETS.md.
 */

const formatMb = (bytes: number) => `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
/** Image headers are read from at most this many bytes. */
const HEADER_BYTES = 2 * 1024 * 1024;
/** The furthest into a file its photo metadata is looked for (to remove a location). */
const MAX_METADATA_BYTES = 16 * 1024 * 1024;
const LQIP_PATTERN = /^data:image\/(webp|png|jpeg);base64,[A-Za-z0-9+/]+={0,2}$/;
const MAX_LQIP_LENGTH = 4096;
const COLOR_PATTERN = /^#[0-9a-f]{6}$/;
/** Most assets one bulk action changes. */
const MAX_BULK = 100;

export const assetV = v.object({
  _id: v.id("assets"),
  _creationTime: v.number(),
  fileName: v.string(),
  mimeType: v.string(),
  kind: assetKindV,
  size: v.number(),
  width: v.optional(v.number()),
  height: v.optional(v.number()),
  lqip: v.optional(v.string()),
  dominantColor: v.optional(v.string()),
  focalPoint: v.optional(focalPointV),
  /** True while the focal point is a computed suggestion. */
  focalPointAuto: v.boolean(),
  alt: v.record(v.string(), v.string()),
  title: v.record(v.string(), v.string()),
  folderId: v.optional(v.id("assetFolders")),
  tags: v.array(v.string()),
  visibility: assetVisibilityV,
  /** For showing the file: the stored file, or a signed URL for assets not served publicly. */
  url: v.union(v.string(), v.null()),
  /** The stable URL the APIs give; null while the asset isn't served publicly. */
  publicUrl: v.union(v.string(), v.null()),
  /** Files it held before being replaced, newest first. */
  previousFiles: v.array(
    v.object({
      fileName: v.string(),
      mimeType: v.string(),
      size: v.number(),
      replacedAt: v.number(),
    }),
  ),
  /** Photo metadata: camera, lens, exposure, when and (unless removed) where it was taken. */
  exif: v.optional(assetExifV),
  /** The location check (AST-02): `pending` or `failed` while the file isn't served. */
  locationCheck: v.optional(v.union(v.literal("pending"), v.literal("failed"))),
  locationCheckError: v.optional(v.string()),
  /** Where the file is kept. */
  storage: storageBackendV,
  /** Why image transforms serve this original as it is (it's over the size limit), or null. */
  transformLimit: v.union(v.string(), v.null()),
  updatedAt: v.number(),
});

async function environmentOf(ctx: QueryCtx, environmentId: Id<"environments">) {
  const environment = await ctx.db.get(environmentId);
  if (!environment) fail("NOT_FOUND", "Environment not found");
  return environment;
}

async function assetOf(ctx: QueryCtx, assetId: Id<"assets">) {
  const asset = await ctx.db.get(assetId);
  if (!asset) fail("NOT_FOUND", "Asset not found");
  return asset;
}

/** An asset as the Studio sees it, with URLs to show and to share its file. */
async function toView(ctx: QueryCtx, asset: Doc<"assets">) {
  const {
    projectId: _p,
    environmentId: _e,
    storageId: _storage,
    objectKey: _object,
    sha256: _s,
    searchText: _t,
    createdBy: _c,
    focalPointAuto,
    tags,
    visibility,
    previousFiles,
    ...view
  } = asset;
  const servable = await isPubliclyServable(ctx, asset);
  // An image whose location check hasn't cleared it isn't shown or shared (AST-02).
  const withheld = fileWithheld(asset);
  return {
    ...view,
    focalPointAuto: focalPointAuto ?? false,
    tags: tags ?? [],
    visibility: visibility ?? "public",
    url: withheld
      ? null
      : servable
        ? await fileUrl(ctx, fileRefOf(asset), { public: true })
        : await signedAssetUrl(ctx, asset),
    publicUrl: servable && !withheld ? stableAssetUrl(asset) : null,
    previousFiles: (previousFiles ?? []).map(({ fileName, mimeType, size, replacedAt }) => ({
      fileName,
      mimeType,
      size,
      replacedAt,
    })),
    storage: backendOf(fileRefOf(asset)),
    transformLimit: transformSourceProblemOf(asset),
  };
}

/** A focal point given with an upload: within the image, or the upload fails. */
function checkFocalPoint(point: { x: number; y: number } | null | undefined) {
  if (point && !(point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1)) {
    fail("VALIDATION_FAILED", "A focal point lies between 0 and 1 on both axes");
  }
}

/** The preview and color the Studio computed for an upload, checked. */
function checkPreview(args: { lqip?: string | undefined; dominantColor?: string | undefined }) {
  if (
    args.lqip !== undefined &&
    (args.lqip.length > MAX_LQIP_LENGTH || !LQIP_PATTERN.test(args.lqip))
  ) {
    fail("VALIDATION_FAILED", "The preview must be a small base64 image data URL");
  }
  if (args.dominantColor !== undefined && !COLOR_PATTERN.test(args.dominantColor)) {
    fail("VALIDATION_FAILED", "The dominant color must look like #1e293b");
  }
}

/** A folder of the environment, or a failure. */
async function folderIn(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
  folderId: Id<"assetFolders">,
) {
  const folder = await ctx.db.get(folderId);
  if (!folder || folder.environmentId !== environmentId) fail("NOT_FOUND", "Folder not found");
  return folder;
}

const mimeTypeOf = (contentType: string | undefined) =>
  (contentType ?? "application/octet-stream").split(";")[0]?.trim().toLowerCase() ||
  "application/octet-stream";

/**
 * A URL to upload one file to Convex storage; the upload answers with a storage id for
 * `create`. Uploads straight to R2 start with `assetUploads.start` instead.
 */
export const generateUploadUrl = mutation({
  args: { environmentId: v.id("environments") },
  returns: v.string(),
  handler: async (ctx, { environmentId }) => {
    const environment = await environmentOf(ctx, environmentId);
    await requirePermission(ctx, environment.projectId, "content:create");
    return await ctx.storage.generateUploadUrl();
  },
});

export interface NewAsset {
  /** The stored file: from Convex storage (`convexUpload`) or R2 (`storeFile`, uploads). */
  file: StoredFile;
  fileName: string;
  lqip?: string | undefined;
  dominantColor?: string | undefined;
  focalPoint?: { x: number; y: number } | undefined;
  folderId?: Id<"assetFolders"> | undefined;
}

/**
 * Adds an uploaded file to the library as `actorId` (a member, or `token:<id>` for the MCP
 * server), or returns the asset that already holds it. The caller checks content:create.
 */
export async function insertAsset(
  ctx: MutationCtx,
  environment: Doc<"environments">,
  actorId: string,
  args: NewAsset,
): Promise<{ assetId: Id<"assets">; duplicate: boolean }> {
  const { file } = args;
  const maxBytes = maxAssetBytes(backendOf(file.ref));
  if (file.size > maxBytes) {
    await deleteFile(ctx, file.ref);
    fail("VALIDATION_FAILED", `Files can be up to ${formatMb(maxBytes)}`);
  }
  const existing = await ctx.db
    .query("assets")
    .withIndex("by_env_sha", (q) =>
      q.eq("environmentId", environment._id).eq("sha256", file.sha256),
    )
    .first();
  if (existing) {
    await deleteFile(ctx, file.ref);
    return { assetId: existing._id, duplicate: true };
  }
  const fileName = args.fileName.trim().slice(0, 255) || "file";
  checkPreview(args);
  checkFocalPoint(args.focalPoint);
  if (args.folderId) await folderIn(ctx, environment._id, args.folderId);
  const mimeType = mimeTypeOf(file.contentType);
  const kind = assetKind(mimeType);
  // Images aren't served until the server has looked for a location in them (`analyze`).
  const checkLocation = kind === "image" && !(await keepsLocation(ctx, environment.projectId));
  const assetId = await ctx.db.insert("assets", {
    projectId: environment.projectId,
    environmentId: environment._id,
    ...refFields(file.ref),
    fileName,
    mimeType,
    kind,
    size: file.size,
    sha256: file.sha256,
    ...(args.lqip !== undefined ? { lqip: args.lqip } : {}),
    ...(args.dominantColor !== undefined ? { dominantColor: args.dominantColor } : {}),
    ...(args.focalPoint && kind === "image"
      ? { focalPoint: args.focalPoint, focalPointAuto: true }
      : {}),
    ...(args.folderId ? { folderId: args.folderId } : {}),
    ...(checkLocation ? { locationCheck: "pending" as const } : {}),
    alt: {},
    title: {},
    searchText: fileName,
    createdBy: actorId,
    updatedAt: Date.now(),
  });
  if (kind === "image") await ctx.scheduler.runAfter(0, internal.assets.analyze, { assetId });
  // A file that landed in Convex storage on an R2 deployment (an import, an old client) moves.
  if (backendOf(file.ref) !== defaultBackend()) {
    await ctx.scheduler.runAfter(0, internal.assetMigration.moveOne, {
      assetId,
      to: defaultBackend(),
    });
  }
  await audit(ctx, {
    projectId: environment.projectId,
    environmentId: environment._id,
    actorId,
    action: "asset.create",
    targetType: "asset",
    targetId: assetId,
    details: { fileName, mimeType, size: file.size },
  });
  await emitWebhookEvent(ctx, {
    environment,
    event: "asset.create",
    actorId,
    asset: { id: assetId, fileName, mimeType },
  });
  // Change feed (lib/changes.ts).
  await recordAssetChange(ctx, { environmentId: environment._id, assetId, action: "create" });
  return { assetId, duplicate: false };
}

/** Adds a file uploaded to Convex storage to the library, or returns the asset that holds it. */
export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    storageId: v.id("_storage"),
    fileName: v.string(),
    lqip: v.optional(v.string()),
    dominantColor: v.optional(v.string()),
    /** A computed focal point suggestion (the Studio's saliency estimate). */
    focalPoint: v.optional(focalPointV),
    /** The folder to put it in; the root without. */
    folderId: v.optional(v.id("assetFolders")),
  },
  returns: v.object({ assetId: v.id("assets"), duplicate: v.boolean() }),
  handler: async (ctx, { environmentId, storageId, ...args }) => {
    const environment = await environmentOf(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:create");
    const file = await convexUpload(ctx, storageId);
    if (!file) fail("NOT_FOUND", "The upload wasn't found; upload the file again");
    return await insertAsset(ctx, environment, userId, { ...args, file });
  },
});

/** Adds a file an action stored (`storeFile`) to the library, as the calling member. */
export const createStored = internalMutation({
  args: {
    environmentId: v.id("environments"),
    file: storedFileV,
    fileName: v.string(),
    folderId: v.optional(v.id("assetFolders")),
  },
  returns: v.object({ assetId: v.id("assets"), duplicate: v.boolean() }),
  handler: async (ctx, { environmentId, ...args }) => {
    const environment = await environmentOf(ctx, environmentId);
    const { userId } = await requirePermission(ctx, environment.projectId, "content:create");
    return await insertAsset(ctx, environment, userId, args);
  },
});

export interface FileReplacement {
  file: StoredFile;
  fileName?: string | undefined;
  lqip?: string | undefined;
  dominantColor?: string | undefined;
  focalPoint?: { x: number; y: number } | undefined;
}

/**
 * Gives an asset a new file of the same kind as `userId`, keeping its id, texts, tags, folder
 * and stable URL. Size, hash, preview and photo metadata follow the new file; a computed focal
 * point is replaced, a chosen one kept. The old file stays as history (the newest ten), so URLs
 * already handed out keep working until caches refresh. The caller checks content:update.
 */
export async function replaceAssetFile(
  ctx: MutationCtx,
  asset: Doc<"assets">,
  userId: string,
  args: FileReplacement,
): Promise<void> {
  const { file } = args;
  const refuse = async (message: string): Promise<never> => {
    await deleteFile(ctx, file.ref);
    fail("VALIDATION_FAILED", message);
  };
  const maxBytes = maxAssetBytes(backendOf(file.ref));
  if (file.size > maxBytes) await refuse(`Files can be up to ${formatMb(maxBytes)}`);
  if (file.sha256 === asset.sha256) await refuse("That's the file the asset already has");
  const mimeType = mimeTypeOf(file.contentType);
  const kind = assetKind(mimeType);
  if (kind !== asset.kind) {
    await refuse(`Replace it with another ${asset.kind} file, so entries using it still fit`);
  }
  checkPreview(args);
  checkFocalPoint(args.focalPoint);
  const now = Date.now();
  const history = [
    {
      ...refFields(fileRefOf(asset)),
      fileName: asset.fileName,
      mimeType: asset.mimeType,
      size: asset.size,
      sha256: asset.sha256,
      replacedAt: now,
      replacedBy: userId,
    },
    ...(asset.previousFiles ?? []),
  ];
  const kept = history.slice(0, MAX_PREVIOUS_FILES);
  const keepManualPoint = asset.focalPoint && !asset.focalPointAuto;
  const fileName = args.fileName?.trim().slice(0, 255) || asset.fileName;
  await ctx.db.patch(asset._id, {
    ...refFields(file.ref),
    fileName,
    mimeType,
    size: file.size,
    sha256: file.sha256,
    width: undefined,
    height: undefined,
    exif: undefined,
    // The new file isn't served until it's checked for a location (`analyze`).
    locationCheck:
      kind === "image" && !(await keepsLocation(ctx, asset.projectId)) ? "pending" : undefined,
    locationCheckError: undefined,
    lqip: args.lqip,
    dominantColor: args.dominantColor,
    ...(keepManualPoint
      ? {}
      : {
          focalPoint: kind === "image" ? args.focalPoint : undefined,
          focalPointAuto: kind === "image" && args.focalPoint ? true : undefined,
        }),
    previousFiles: kept,
    searchText: searchTextOf({ ...asset, fileName }),
    updatedAt: now,
  });
  for (const dropped of history.slice(MAX_PREVIOUS_FILES)) {
    await deleteFileIfUnused(ctx, fileRefOf(dropped));
  }
  if (kind === "image") {
    await ctx.scheduler.runAfter(0, internal.assets.analyze, { assetId: asset._id });
  }
  if (backendOf(file.ref) !== defaultBackend()) {
    await ctx.scheduler.runAfter(0, internal.assetMigration.moveOne, {
      assetId: asset._id,
      to: defaultBackend(),
    });
  }
  await audit(ctx, {
    projectId: asset.projectId,
    environmentId: asset.environmentId,
    actorId: userId,
    action: "asset.replace",
    targetType: "asset",
    targetId: asset._id,
    details: { fileName, previousFileName: asset.fileName, mimeType, size: file.size },
  });
  await emitWebhookEvent(ctx, {
    environment: await environmentOf(ctx, asset.environmentId),
    event: "asset.replace",
    actorId: userId,
    asset: {
      id: asset._id,
      fileName,
      mimeType,
      sha256: sha256Hex(file.sha256),
      previousSha256: sha256Hex(asset.sha256),
      previousFileName: asset.fileName,
    },
  });
  // Change feed (lib/changes.ts): caches of the asset's URL and responses embedding it purge.
  await recordAssetChange(ctx, {
    environmentId: asset.environmentId,
    assetId: asset._id,
    action: "update",
  });
}

/** Replaces an asset's file with one uploaded to Convex storage (see `replaceAssetFile`). */
export const replaceFile = mutation({
  args: {
    assetId: v.id("assets"),
    storageId: v.id("_storage"),
    fileName: v.optional(v.string()),
    lqip: v.optional(v.string()),
    dominantColor: v.optional(v.string()),
    focalPoint: v.optional(focalPointV),
  },
  returns: v.null(),
  handler: async (ctx, { assetId, storageId, ...args }) => {
    const asset = await assetOf(ctx, assetId);
    const { userId } = await requirePermission(ctx, asset.projectId, "content:update");
    const file = await convexUpload(ctx, storageId);
    if (!file) fail("NOT_FOUND", "The upload wasn't found; upload the file again");
    await replaceAssetFile(ctx, asset, userId, { ...args, file });
    return null;
  },
});

/** What `analyze` reads: the asset's current file, and whether its project keeps locations. */
export const analysisTarget = internalQuery({
  args: { assetId: v.id("assets") },
  returns: v.union(
    v.null(),
    v.object({
      ref: assetFileRefV,
      size: v.number(),
      mimeType: v.string(),
      fileName: v.string(),
      keepLocation: v.boolean(),
    }),
  ),
  handler: async (ctx, { assetId }) => {
    const asset = await ctx.db.get(assetId);
    if (!asset) return null;
    return {
      ref: fileRefOf(asset),
      size: asset.size,
      mimeType: asset.mimeType,
      fileName: asset.fileName,
      keepLocation: await keepsLocation(ctx, asset.projectId),
    };
  },
});

/**
 * Records what `analyze` read from `ref`, and the file without its location when one was
 * written. A file replaced meanwhile has its own analysis coming; the copy is then dropped.
 */
export const setAnalysis = internalMutation({
  args: {
    assetId: v.id("assets"),
    ref: assetFileRefV,
    width: v.optional(v.number()),
    height: v.optional(v.number()),
    exif: v.optional(assetExifV),
    withoutLocation: v.optional(storedFileV),
    /** Why the location check failed; the file then stays unserved. */
    locationCheckError: v.optional(v.string()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const asset = await ctx.db.get(args.assetId);
    if (!asset || !sameRef(fileRefOf(asset), args.ref)) {
      if (args.withoutLocation) await deleteFileIfUnused(ctx, args.withoutLocation.ref);
      return null;
    }
    const replacement = args.withoutLocation;
    await ctx.db.patch(asset._id, {
      ...(args.width !== undefined && args.height !== undefined
        ? { width: args.width, height: args.height }
        : {}),
      ...(args.exif ? { exif: args.exif } : {}),
      locationCheck: args.locationCheckError ? ("failed" as const) : undefined,
      locationCheckError: args.locationCheckError,
      ...(replacement
        ? { ...refFields(replacement.ref), size: replacement.size, sha256: replacement.sha256 }
        : {}),
    });
    // Clones sharing the old file keep it; it goes with the last of them.
    if (replacement) await deleteFileIfUnused(ctx, args.ref);
    // A new file, or one now served after its check: caches of the asset's URL purge.
    if (replacement || (asset.locationCheck && !args.locationCheckError)) {
      await recordAssetChange(ctx, {
        environmentId: asset.environmentId,
        assetId: asset._id,
        action: "update",
      });
    }
    return null;
  },
});

/**
 * Reads an image's width, height and photo metadata from the stored file, and removes the
 * location from it unless the project keeps locations (AST-02). The Studio removes it before
 * uploading; this is the check for files that arrive any other way (APIs, imports, MCP). A
 * file without its location is a new file, so clones sharing the original keep theirs.
 */
export const analyze = internalAction({
  args: { assetId: v.id("assets") },
  returns: v.null(),
  handler: async (ctx, { assetId }): Promise<null> => {
    const target = await ctx.runQuery(internal.assets.analysisTarget, { assetId });
    if (!target) return null;
    // Any failure leaves the file unserved, with the reason shown in the asset sheet.
    const fail = async (locationCheckError: string) => {
      await ctx.runMutation(internal.assets.setAnalysis, {
        assetId,
        ref: target.ref,
        locationCheckError,
      });
      return null;
    };
    try {
      let head = await readFile(ctx, target.ref, HEADER_BYTES);
      if (!head) return await fail("The file couldn't be read to check it for a location");
      const size = imageSize(head);
      const exif = readExif(head) ?? {};
      let withoutLocation: StoredFile | null = null;
      let problem: string | undefined;
      if (!target.keepLocation) {
        let stripped = stripGps(head);
        if (stripped.status === "incomplete" && stripped.needBytes <= MAX_METADATA_BYTES) {
          head = (await readFile(ctx, target.ref, stripped.needBytes)) ?? head;
          stripped = stripGps(head);
        }
        if (stripped.status === "removed") {
          withoutLocation = await replaceHead(
            ctx,
            target.ref,
            { size: target.size, contentType: target.mimeType, fileName: target.fileName },
            new Uint8Array(stripped.bytes),
          );
        }
        delete exif.gps;
        if (withoutLocation) exif.gpsRemoved = true;
        else if (stripped.status !== "none") {
          exif.gpsInFile = true;
          problem = "The photo's location couldn't be removed, so the file isn't served";
        }
      }
      await ctx.runMutation(internal.assets.setAnalysis, {
        assetId,
        ref: target.ref,
        ...(size ? size : {}),
        ...(Object.keys(exif).length > 0 ? { exif } : {}),
        ...(withoutLocation ? { withoutLocation } : {}),
        ...(problem ? { locationCheckError: problem } : {}),
      });
    } catch (error) {
      return await fail(
        `Checking the file for a location failed: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
    return null;
  },
});

/** Fails unless the caller may add assets to the environment. */
export const checkUploadAccess = internalQuery({
  args: { environmentId: v.id("environments") },
  returns: v.null(),
  handler: async (ctx, { environmentId }) => {
    const environment = await environmentOf(ctx, environmentId);
    await requirePermission(ctx, environment.projectId, "content:create");
    return null;
  },
});

/** The file name in a URL's path, or a fallback. */
function fileNameFromUrl(url: URL): string {
  const last = url.pathname.split("/").filter(Boolean).at(-1);
  try {
    return last ? decodeURIComponent(last) : "download";
  } catch {
    return last ?? "download";
  }
}

/**
 * Downloads a file from a public http(s) URL. Downloads are held in memory, so they're capped at
 * Convex storage's limit whatever the storage.
 */
export async function fetchAssetFromUrl(
  input: string,
): Promise<{ body: ArrayBuffer; contentType: string; fileName: string }> {
  let url: URL;
  try {
    url = new URL(input.trim());
  } catch {
    fail("VALIDATION_FAILED", "Enter a full URL, like https://example.com/photo.jpg");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    fail("VALIDATION_FAILED", "Only http and https URLs can be imported");
  }
  let response: Response;
  try {
    response = await fetch(url, { redirect: "follow", signal: AbortSignal.timeout(30_000) });
  } catch {
    fail("VALIDATION_FAILED", "The file couldn't be downloaded");
  }
  if (!response.ok) fail("VALIDATION_FAILED", `The server answered ${response.status}`);
  const declared = Number(response.headers.get("content-length") ?? "0");
  const tooLarge = `Files from a URL can be up to ${formatMb(CONVEX_MAX_ASSET_BYTES)}`;
  if (declared > CONVEX_MAX_ASSET_BYTES) fail("VALIDATION_FAILED", tooLarge);
  const body = await response.arrayBuffer();
  if (body.byteLength > CONVEX_MAX_ASSET_BYTES) fail("VALIDATION_FAILED", tooLarge);
  return {
    body,
    contentType: response.headers.get("content-type") ?? "application/octet-stream",
    fileName: fileNameFromUrl(url),
  };
}

/** Downloads a file from a public URL into the library, in the deployment's storage. */
export const importFromUrl = action({
  args: {
    environmentId: v.id("environments"),
    url: v.string(),
    folderId: v.optional(v.id("assetFolders")),
  },
  returns: v.object({ assetId: v.id("assets"), duplicate: v.boolean() }),
  handler: async (ctx, args): Promise<{ assetId: Id<"assets">; duplicate: boolean }> => {
    await ctx.runQuery(internal.assets.checkUploadAccess, { environmentId: args.environmentId });
    const { body, contentType, fileName } = await fetchAssetFromUrl(args.url);
    const file = await storeFile(ctx, new Uint8Array(body), { fileName, contentType });
    return await ctx.runMutation(internal.assets.createStored, {
      environmentId: args.environmentId,
      file,
      fileName,
      ...(args.folderId ? { folderId: args.folderId } : {}),
    });
  },
});

/**
 * The library, newest first. Filters: kind, folder ("root": outside folders), tags (any of
 * them), upload time, and a search over names, titles, alt texts and tags. Searches and tag
 * filters return their best matches in one page.
 */
export const list = query({
  args: {
    environmentId: v.id("environments"),
    kind: v.optional(assetKindV),
    search: v.optional(v.string()),
    folderId: v.optional(v.union(v.id("assetFolders"), v.literal("root"))),
    tags: v.optional(v.array(v.string())),
    from: v.optional(v.number()),
    to: v.optional(v.number()),
    paginationOpts: paginationOptsValidator,
  },
  returns: paginationResultValidator(assetV),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    const folder = args.folderId === "root" ? undefined : args.folderId;
    const tags = (args.tags ?? []).map(normalizeTag);
    const from = args.from ?? 0;
    const to = args.to ?? Number.MAX_SAFE_INTEGER;
    const matches = (asset: Doc<"assets">) =>
      (!args.kind || asset.kind === args.kind) &&
      (args.folderId === undefined || asset.folderId === folder) &&
      asset._creationTime >= from &&
      asset._creationTime <= to &&
      (tags.length === 0 || tags.some((tag) => asset.tags?.includes(tag)));
    const onePage = async (rows: Doc<"assets">[]) => ({
      page: await Promise.all(rows.filter(matches).map((asset) => toView(ctx, asset))),
      isDone: true,
      continueCursor: "",
    });

    const search = args.search?.trim();
    if (search) {
      const hits = await ctx.db
        .query("assets")
        .withSearchIndex("search_text", (q) => {
          const base = q.search("searchText", search).eq("environmentId", environment._id);
          return args.kind ? base.eq("kind", args.kind) : base;
        })
        .take(100);
      return await onePage(hits);
    }
    if (tags.length > 0) {
      const ids = new Set<Id<"assets">>();
      for (const tag of tags) {
        const links = await ctx.db
          .query("assetTagLinks")
          .withIndex("by_env_tag", (q) => q.eq("environmentId", environment._id).eq("tag", tag))
          .take(500);
        for (const link of links) ids.add(link.assetId);
      }
      const rows = (await Promise.all([...ids].map((id) => ctx.db.get(id)))).filter(
        (asset): asset is Doc<"assets"> => asset !== null,
      );
      rows.sort((a, b) => b._creationTime - a._creationTime);
      return await onePage(rows.slice(0, 200));
    }
    const numItems = Math.min(args.paginationOpts.numItems, 100);
    const kind = args.kind;
    const inFolder = () =>
      ctx.db
        .query("assets")
        .withIndex("by_env_folder", (q) =>
          q
            .eq("environmentId", environment._id)
            .eq("folderId", folder)
            .gte("_creationTime", from)
            .lte("_creationTime", to),
        );
    const base =
      args.folderId !== undefined
        ? kind
          ? inFolder().filter((q) => q.eq(q.field("kind"), kind))
          : inFolder()
        : kind
          ? ctx.db
              .query("assets")
              .withIndex("by_env_kind", (q) =>
                q
                  .eq("environmentId", environment._id)
                  .eq("kind", kind)
                  .gte("_creationTime", from)
                  .lte("_creationTime", to),
              )
          : ctx.db
              .query("assets")
              .withIndex("by_env", (q) =>
                q
                  .eq("environmentId", environment._id)
                  .gte("_creationTime", from)
                  .lte("_creationTime", to),
              );
    const result = await base.order("desc").paginate({ ...args.paginationOpts, numItems });
    return { ...result, page: await Promise.all(result.page.map((asset) => toView(ctx, asset))) };
  },
});

export const get = query({
  args: { assetId: v.id("assets") },
  returns: v.union(assetV, v.null()),
  handler: async (ctx, { assetId }) => {
    const asset = await ctx.db.get(assetId);
    if (!asset) return null;
    await requirePermission(ctx, asset.projectId, "content:read");
    return await toView(ctx, asset);
  },
});

/** Assets by id, in order; null for ids that aren't assets of the environment. */
export const getMany = query({
  args: { environmentId: v.id("environments"), assetIds: v.array(v.string()) },
  returns: v.array(v.union(assetV, v.null())),
  handler: async (ctx, args) => {
    const environment = await environmentOf(ctx, args.environmentId);
    await requirePermission(ctx, environment.projectId, "content:read");
    if (args.assetIds.length > 100) fail("VALIDATION_FAILED", "Ask for at most 100 assets at once");
    return await Promise.all(
      args.assetIds.map(async (id) => {
        const assetId = ctx.db.normalizeId("assets", id);
        const asset = assetId ? await ctx.db.get(assetId) : null;
        return asset && asset.environmentId === environment._id ? await toView(ctx, asset) : null;
      }),
    );
  },
});

/** A fresh expiring URL for an asset's file, private or not (Copy link, curl). */
export const createSignedUrl = mutation({
  args: { assetId: v.id("assets") },
  returns: v.object({ url: v.string(), expiresAt: v.number() }),
  handler: async (ctx, { assetId }) => {
    const asset = await assetOf(ctx, assetId);
    await requirePermission(ctx, asset.projectId, "content:read");
    await ensureSigningKey(ctx);
    const url = await signedAssetUrl(ctx, asset);
    if (!url) fail("CONFLICT", "No key to sign URLs with");
    return { url, expiresAt: Number(new URL(url).searchParams.get("exp")) * 1000 };
  },
});

const setLocaleText = (texts: Record<string, string>, locale: string, value: string) => {
  const { [locale]: _previous, ...rest } = texts;
  const trimmed = value.trim();
  return trimmed ? { ...rest, [locale]: trimmed.slice(0, 1000) } : rest;
};

const assetChangeArgs = {
  fileName: v.optional(v.string()),
  locale: v.optional(v.string()),
  alt: v.optional(v.string()),
  title: v.optional(v.string()),
  focalPoint: v.optional(v.union(focalPointV, v.null())),
  /** A folder of the environment, or null for the root. */
  folderId: v.optional(v.union(v.id("assetFolders"), v.null())),
  tags: v.optional(v.array(v.string())),
  visibility: v.optional(assetVisibilityV),
};
const assetChangeV = v.object(assetChangeArgs);
export type AssetChange = Infer<typeof assetChangeV>;

/**
 * Changes an asset as `actor` (a member, or the MCP server's token), who holds content:update;
 * changing visibility also needs content:publish.
 */
export async function updateAsset(
  ctx: MutationCtx,
  asset: Doc<"assets">,
  actor: { userId: string; permissions: readonly string[] },
  args: AssetChange,
): Promise<null> {
  const environment = await environmentOf(ctx, asset.environmentId);
  const patch: Partial<Doc<"assets">> = { updatedAt: Date.now() };
  if (args.fileName !== undefined) {
    const fileName = args.fileName.trim();
    if (!fileName || fileName.length > 255) {
      fail("VALIDATION_FAILED", "A file name has 1 to 255 characters", { field: "fileName" });
    }
    patch.fileName = fileName;
  }
  if (args.alt !== undefined || args.title !== undefined) {
    const locale = args.locale ?? environment.defaultLocale;
    if (!environment.locales.some((candidate) => candidate.code === locale)) {
      fail("VALIDATION_FAILED", `Locale "${locale}" isn't configured`);
    }
    if (args.alt !== undefined) patch.alt = setLocaleText(asset.alt, locale, args.alt);
    if (args.title !== undefined) patch.title = setLocaleText(asset.title, locale, args.title);
  }
  if (args.focalPoint !== undefined) {
    checkFocalPoint(args.focalPoint);
    // Someone chose it (or cleared it): computed suggestions no longer replace it.
    patch.focalPoint = args.focalPoint ?? undefined;
    patch.focalPointAuto = undefined;
  }
  if (args.folderId !== undefined) {
    if (args.folderId) await folderIn(ctx, asset.environmentId, args.folderId);
    patch.folderId = args.folderId ?? undefined;
  }
  if (args.visibility !== undefined && args.visibility !== (asset.visibility ?? "public")) {
    if (!actor.permissions.includes("content:publish")) {
      fail("FORBIDDEN", "Changing who can fetch an asset needs content:publish");
    }
    if (args.visibility !== "public") await ensureSigningKey(ctx);
    patch.visibility = args.visibility === "public" ? undefined : args.visibility;
    await audit(ctx, {
      projectId: asset.projectId,
      environmentId: asset.environmentId,
      actorId: actor.userId,
      action: "asset.visibility",
      targetType: "asset",
      targetId: asset._id,
      details: { fileName: asset.fileName, visibility: args.visibility },
    });
  }
  const next = { ...asset, ...patch };
  await ctx.db.patch(asset._id, { ...patch, searchText: searchTextOf(next) });
  if (args.tags !== undefined) await setAssetTags(ctx, { ...next }, args.tags);
  // Change feed (lib/changes.ts).
  await recordAssetChange(ctx, {
    environmentId: asset.environmentId,
    assetId: asset._id,
    action: "update",
  });
  return null;
}

/**
 * Changes an asset: its file name, alt text and title in one locale, focal point, folder, tags
 * or visibility. Changing visibility needs `content:publish`: it decides who can fetch the file.
 */
export const update = mutation({
  args: { assetId: v.id("assets"), ...assetChangeArgs },
  returns: v.null(),
  handler: async (ctx: MutationCtx, { assetId, ...args }) => {
    const asset = await assetOf(ctx, assetId);
    const access = await requirePermission(ctx, asset.projectId, "content:update");
    return await updateAsset(ctx, asset, access, args);
  },
});

/** Assets of one environment by id, for bulk actions; fails for others. */
async function bulkAssets(ctx: QueryCtx, assetIds: readonly Id<"assets">[]) {
  if (assetIds.length === 0 || assetIds.length > MAX_BULK) {
    fail("VALIDATION_FAILED", `Choose 1 to ${MAX_BULK} assets`);
  }
  const assets = await Promise.all(assetIds.map((assetId) => assetOf(ctx, assetId)));
  const first = assets[0];
  if (!first || assets.some((asset) => asset.environmentId !== first.environmentId)) {
    fail("VALIDATION_FAILED", "Bulk actions work on assets of one environment");
  }
  return { assets, first };
}

/** Moves assets into a folder, or to the root with null. */
export const moveMany = mutation({
  args: {
    assetIds: v.array(v.id("assets")),
    folderId: v.union(v.id("assetFolders"), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { assets, first } = await bulkAssets(ctx, args.assetIds);
    await requirePermission(ctx, first.projectId, "content:update");
    if (args.folderId) await folderIn(ctx, first.environmentId, args.folderId);
    const now = Date.now();
    for (const asset of assets) {
      await ctx.db.patch(asset._id, { folderId: args.folderId ?? undefined, updatedAt: now });
      await recordAssetChange(ctx, {
        environmentId: asset.environmentId,
        assetId: asset._id,
        action: "update",
      });
    }
    return null;
  },
});

/** Adds and removes tags on several assets at once. */
export const tagMany = mutation({
  args: {
    assetIds: v.array(v.id("assets")),
    add: v.optional(v.array(v.string())),
    remove: v.optional(v.array(v.string())),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { assets, first } = await bulkAssets(ctx, args.assetIds);
    await requirePermission(ctx, first.projectId, "content:update");
    const add = (args.add ?? []).map(normalizeTag);
    const remove = (args.remove ?? []).map(normalizeTag);
    for (const asset of assets) {
      const tags = [...(asset.tags ?? []), ...add].filter((tag) => !remove.includes(tag));
      await setAssetTags(ctx, asset, tags);
      await recordAssetChange(ctx, {
        environmentId: asset.environmentId,
        assetId: asset._id,
        action: "update",
      });
    }
    return null;
  },
});

/** Deletes an asset row with its files and tag links, audited and announced. */
async function deleteAsset(ctx: MutationCtx, asset: Doc<"assets">, userId: string) {
  await ctx.db.delete(asset._id);
  await deleteAssetRows(ctx, asset._id);
  await deleteAssetFiles(ctx, asset);
  await audit(ctx, {
    projectId: asset.projectId,
    environmentId: asset.environmentId,
    actorId: userId,
    action: "asset.delete",
    targetType: "asset",
    targetId: asset._id,
    details: { fileName: asset.fileName },
  });
  await emitWebhookEvent(ctx, {
    environment: await environmentOf(ctx, asset.environmentId),
    event: "asset.delete",
    actorId: userId,
    asset: { id: asset._id, fileName: asset.fileName, mimeType: asset.mimeType },
  });
  // Change feed (lib/changes.ts).
  await recordAssetChange(ctx, {
    environmentId: asset.environmentId,
    assetId: asset._id,
    action: "delete",
  });
}

/** Deletes an asset and its files. Entries that used it show nothing in its place. */
export const remove = mutation({
  args: { assetId: v.id("assets") },
  returns: v.null(),
  handler: async (ctx, { assetId }) => {
    const asset = await assetOf(ctx, assetId);
    const { userId } = await requirePermission(ctx, asset.projectId, "content:delete");
    await deleteAsset(ctx, asset, userId);
    return null;
  },
});

/** Deletes several assets. */
export const removeMany = mutation({
  args: { assetIds: v.array(v.id("assets")) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const { assets, first } = await bulkAssets(ctx, args.assetIds);
    const { userId } = await requirePermission(ctx, first.projectId, "content:delete");
    for (const asset of assets) await deleteAsset(ctx, asset, userId);
    return null;
  },
});
