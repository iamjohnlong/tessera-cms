import { v } from "convex/values";
import { internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import {
  type ActionCtx,
  internalAction,
  internalMutation,
  internalQuery,
  type MutationCtx,
} from "./_generated/server";
import {
  type AssetFileRef,
  assetFileRefV,
  backendOf,
  CONVEX_MAX_ASSET_BYTES,
  copyFile,
  deleteFile,
  deleteFileIfUnused,
  fileRefOf,
  r2Configured,
  refFields,
  sameRef,
} from "./lib/assetStorage";
import { type StorageBackend, storageBackendV } from "./lib/assetStorageSchema";
import { recordAssetChange } from "./lib/changes";
import { fail } from "./lib/errors";

/**
 * Moving asset files between Convex storage and R2 (AST-01, docs/ASSETS.md):
 *
 *     npx convex run assetMigration:start '{"to":"r2"}'
 *     npx convex run assetMigration:start '{"to":"r2","assetIds":["…"]}'
 *     npx convex run assetMigration:status
 *     npx convex run assetMigration:stop '{"migrationId":"…"}'
 *     npx convex run assetMigration:resume '{"migrationId":"…"}'
 *
 * A move runs in batches (an action per batch), saving its cursor after each, so it can stop and
 * resume. Each file is copied, the row is pointed at the copy only if it still points at the
 * original, and the original is deleted unless another row (a clone) still uses it. Moving a file
 * twice does nothing, so a batch that ran halfway is safe to run again. Instance owners and
 * admins can also start one in Settings → Assets.
 */

const DEFAULT_BATCH = 10;
const MAX_BATCH = 50;
/** Failures kept on a migration row. */
const MAX_ERRORS = 20;
/** Times `moveOne` tries again when the asset's file changed while it was copied. */
const MAX_ATTEMPTS = 3;

/** Starts a move into `to`; only one runs at a time. Returns its id. */
export async function startMigration(
  ctx: MutationCtx,
  args: {
    to: StorageBackend;
    projectId?: Id<"projects"> | undefined;
    assetIds?: Id<"assets">[] | undefined;
    batchSize?: number | undefined;
    startedBy: string;
  },
): Promise<Id<"assetMigrations">> {
  if (args.to === "r2" && !r2Configured()) {
    fail("CONFLICT", "R2 isn't configured: set R2_BUCKET, R2_ENDPOINT and the access keys first");
  }
  const running = await ctx.db
    .query("assetMigrations")
    .withIndex("by_status", (q) => q.eq("status", "running"))
    .first();
  if (running) fail("CONFLICT", "A move is already running; stop it or wait for it to finish");
  const migrationId = await ctx.db.insert("assetMigrations", {
    to: args.to,
    status: "running",
    ...(args.assetIds ? { assetIds: args.assetIds } : {}),
    ...(args.projectId ? { projectId: args.projectId } : {}),
    cursor: null,
    batchSize: Math.min(Math.max(Math.floor(args.batchSize ?? DEFAULT_BATCH), 1), MAX_BATCH),
    moved: 0,
    skipped: 0,
    failed: 0,
    errors: [],
    startedBy: args.startedBy,
    updatedAt: Date.now(),
  });
  await ctx.scheduler.runAfter(0, internal.assetMigration.runBatch, { migrationId });
  return migrationId;
}

export const start = internalMutation({
  args: {
    to: storageBackendV,
    projectId: v.optional(v.id("projects")),
    assetIds: v.optional(v.array(v.id("assets"))),
    batchSize: v.optional(v.number()),
  },
  returns: v.id("assetMigrations"),
  handler: async (ctx, args) => await startMigration(ctx, { ...args, startedBy: "cli" }),
});

export const migrationV = v.object({
  _id: v.id("assetMigrations"),
  _creationTime: v.number(),
  to: storageBackendV,
  status: v.union(
    v.literal("running"),
    v.literal("done"),
    v.literal("stopped"),
    v.literal("failed"),
  ),
  assetIds: v.optional(v.array(v.id("assets"))),
  projectId: v.optional(v.id("projects")),
  cursor: v.union(v.string(), v.null()),
  batchSize: v.number(),
  moved: v.number(),
  skipped: v.number(),
  failed: v.number(),
  errors: v.array(v.object({ assetId: v.string(), message: v.string() })),
  startedBy: v.string(),
  updatedAt: v.number(),
});

/** The latest moves, newest first. */
export const status = internalQuery({
  args: {},
  returns: v.array(migrationV),
  handler: async (ctx) => await ctx.db.query("assetMigrations").order("desc").take(5),
});

export const stop = internalMutation({
  args: { migrationId: v.id("assetMigrations") },
  returns: v.null(),
  handler: async (ctx, { migrationId }) => {
    const migration = await ctx.db.get(migrationId);
    if (migration?.status === "running") {
      await ctx.db.patch(migrationId, { status: "stopped", updatedAt: Date.now() });
    }
    return null;
  },
});

/** Continues a stopped or failed move from its saved cursor. */
export const resume = internalMutation({
  args: { migrationId: v.id("assetMigrations") },
  returns: v.null(),
  handler: async (ctx, { migrationId }) => {
    const migration = await ctx.db.get(migrationId);
    if (!migration) fail("NOT_FOUND", "No such move");
    if (migration.status !== "stopped" && migration.status !== "failed") {
      fail("CONFLICT", `The move is ${migration.status}`);
    }
    const running = await ctx.db
      .query("assetMigrations")
      .withIndex("by_status", (q) => q.eq("status", "running"))
      .first();
    if (running) fail("CONFLICT", "Another move is running");
    await ctx.db.patch(migrationId, { status: "running", updatedAt: Date.now() });
    await ctx.scheduler.runAfter(0, internal.assetMigration.runBatch, { migrationId });
    return null;
  },
});

const fileToMoveV = v.object({
  ref: assetFileRefV,
  size: v.number(),
  fileName: v.string(),
  mimeType: v.string(),
});

/** An asset's files (its current one and those it replaced) that aren't in `to` yet. */
function filesToMove(asset: Doc<"assets">, to: StorageBackend) {
  return [asset, ...(asset.previousFiles ?? [])]
    .map((file) => ({
      ref: fileRefOf(file),
      size: file.size,
      fileName: file.fileName,
      mimeType: file.mimeType,
    }))
    .filter((file) => backendOf(file.ref) !== to);
}

/** The next batch of a running move: assets with files to move, and where it continues. */
export const nextBatch = internalQuery({
  args: { migrationId: v.id("assetMigrations") },
  returns: v.union(
    v.null(),
    v.object({
      to: storageBackendV,
      assets: v.array(v.object({ assetId: v.id("assets"), files: v.array(fileToMoveV) })),
      scanned: v.number(),
      cursor: v.union(v.string(), v.null()),
      isDone: v.boolean(),
    }),
  ),
  handler: async (ctx, { migrationId }) => {
    const migration = await ctx.db.get(migrationId);
    if (migration?.status !== "running") return null;
    let rows: (Doc<"assets"> | null)[];
    let cursor: string | null;
    let isDone: boolean;
    if (migration.assetIds) {
      const start = Number(migration.cursor ?? "0");
      const ids = migration.assetIds.slice(start, start + migration.batchSize);
      rows = await Promise.all(ids.map((id) => ctx.db.get(id)));
      cursor = String(start + ids.length);
      isDone = start + ids.length >= migration.assetIds.length;
    } else {
      const projectId = migration.projectId;
      const query = ctx.db.query("assets");
      const page = await (projectId
        ? query.filter((q) => q.eq(q.field("projectId"), projectId))
        : query
      ).paginate({ cursor: migration.cursor, numItems: migration.batchSize });
      rows = page.page;
      cursor = page.continueCursor;
      isDone = page.isDone;
    }
    return {
      to: migration.to,
      assets: rows.flatMap((asset) =>
        asset ? [{ assetId: asset._id, files: filesToMove(asset, migration.to) }] : [],
      ),
      scanned: rows.length,
      cursor,
      isDone,
    };
  },
});

/**
 * Points a row at the copy `to` if it still uses `from` (as its file or a replaced one), then
 * deletes `from` unless a clone still uses it. False when the row moved on meanwhile.
 */
export const swap = internalMutation({
  args: { assetId: v.id("assets"), from: assetFileRefV, to: assetFileRefV },
  returns: v.boolean(),
  handler: async (ctx, { assetId, from, to }) => {
    const asset = await ctx.db.get(assetId);
    if (!asset) return false;
    if (sameRef(fileRefOf(asset), from)) {
      await ctx.db.patch(asset._id, refFields(to));
      // The stable URL now redirects elsewhere: caches of it purge (lib/changes.ts).
      await recordAssetChange(ctx, {
        environmentId: asset.environmentId,
        assetId: asset._id,
        action: "update",
      });
    } else {
      const previous = asset.previousFiles ?? [];
      const index = previous.findIndex((file) => sameRef(fileRefOf(file), from));
      const found = previous[index];
      if (!found) return false;
      await ctx.db.patch(asset._id, {
        previousFiles: previous.map((file, at) =>
          at === index ? { ...file, ...refFields(to) } : file,
        ),
      });
    }
    await deleteFileIfUnused(ctx, from);
    return true;
  },
});

type MoveResult = { status: "moved" } | { status: "stale" } | { status: "failed"; message: string };

/** Copies one file into `to` and swaps the row over to the copy. */
async function moveFile(
  ctx: ActionCtx,
  assetId: Id<"assets">,
  file: { ref: AssetFileRef; size: number; fileName: string; mimeType: string },
  to: StorageBackend,
): Promise<MoveResult> {
  if (to === "convex" && file.size > CONVEX_MAX_ASSET_BYTES) {
    return { status: "failed", message: `${file.fileName} is too large for Convex storage` };
  }
  try {
    const copy = await copyFile(ctx, file.ref, file);
    if (!copy) return { status: "failed", message: `${file.fileName}: the file is gone` };
    const swapped = await ctx.runMutation(internal.assetMigration.swap, {
      assetId,
      from: file.ref,
      to: copy,
    });
    if (swapped) return { status: "moved" };
    await deleteFile(ctx, copy);
    return { status: "stale" };
  } catch (error) {
    return {
      status: "failed",
      message: `${file.fileName}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

/** Moves one batch of a running move, saves its progress and schedules the next. */
export const runBatch = internalAction({
  args: { migrationId: v.id("assetMigrations") },
  returns: v.null(),
  handler: async (ctx, { migrationId }): Promise<null> => {
    const batch = await ctx.runQuery(internal.assetMigration.nextBatch, { migrationId });
    if (!batch) return null;
    let moved = 0;
    let skipped = 0;
    const errors: { assetId: string; message: string }[] = [];
    for (const asset of batch.assets) {
      if (asset.files.length === 0) skipped += 1;
      for (const file of asset.files) {
        const result = await moveFile(ctx, asset.assetId, file, batch.to);
        if (result.status === "moved") moved += 1;
        else if (result.status === "stale") skipped += 1;
        else errors.push({ assetId: asset.assetId, message: result.message });
      }
    }
    skipped += batch.scanned - batch.assets.length;
    await ctx.runMutation(internal.assetMigration.advance, {
      migrationId,
      cursor: batch.cursor,
      isDone: batch.isDone,
      moved,
      skipped,
      errors,
    });
    return null;
  },
});

export const advance = internalMutation({
  args: {
    migrationId: v.id("assetMigrations"),
    cursor: v.union(v.string(), v.null()),
    isDone: v.boolean(),
    moved: v.number(),
    skipped: v.number(),
    errors: v.array(v.object({ assetId: v.string(), message: v.string() })),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const migration = await ctx.db.get(args.migrationId);
    if (!migration) return null;
    const running = migration.status === "running";
    await ctx.db.patch(migration._id, {
      cursor: args.cursor,
      moved: migration.moved + args.moved,
      skipped: migration.skipped + args.skipped,
      failed: migration.failed + args.errors.length,
      errors: [...migration.errors, ...args.errors].slice(-MAX_ERRORS),
      updatedAt: Date.now(),
      ...(running && args.isDone ? { status: "done" as const } : {}),
    });
    if (running && !args.isDone) {
      await ctx.scheduler.runAfter(0, internal.assetMigration.runBatch, {
        migrationId: migration._id,
      });
    }
    return null;
  },
});

export const filesOf = internalQuery({
  args: { assetId: v.id("assets"), to: storageBackendV },
  returns: v.array(fileToMoveV),
  handler: async (ctx, { assetId, to }) => {
    const asset = await ctx.db.get(assetId);
    return asset ? filesToMove(asset, to) : [];
  },
});

/**
 * Moves one asset's files into `to`: a file that arrived in Convex storage on an R2 deployment
 * (bundle imports, the Convex upload path). Tries again when the file changed meanwhile.
 */
export const moveOne = internalAction({
  args: { assetId: v.id("assets"), to: storageBackendV, attempt: v.optional(v.number()) },
  returns: v.null(),
  handler: async (ctx, { assetId, to, attempt = 1 }): Promise<null> => {
    if (to === "r2" && !r2Configured()) return null;
    const files = await ctx.runQuery(internal.assetMigration.filesOf, { assetId, to });
    let stale = false;
    for (const file of files) {
      const result = await moveFile(ctx, assetId, file, to);
      if (result.status === "stale") stale = true;
      if (result.status === "failed") console.warn(`Moving asset ${assetId}: ${result.message}`);
    }
    if (stale && attempt < MAX_ATTEMPTS) {
      await ctx.scheduler.runAfter(1000, internal.assetMigration.moveOne, {
        assetId,
        to,
        attempt: attempt + 1,
      });
    }
    return null;
  },
});
