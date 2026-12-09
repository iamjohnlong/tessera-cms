import { v } from "convex/values";
import type { Doc, Id } from "./_generated/dataModel";
import type { MutationCtx, QueryCtx } from "./_generated/server";
import { requirePermission } from "./lib/access";
import { MAX_FOLDER_DEPTH } from "./lib/assetLibrary";
import { recordAssetChange } from "./lib/changes";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";

/**
 * Folders of an environment's asset library (AST-04, docs/ASSETS.md): a tree, where each asset
 * is in one folder or the root. Names are unique among siblings. Deleting a folder needs it to
 * be empty, or moves what it holds up one level.
 */

const MAX_NAME_LENGTH = 64;
/** Most assets a folder deletion moves up in one go. */
const MAX_MOVED_ASSETS = 2000;

const folderV = v.object({
  _id: v.id("assetFolders"),
  _creationTime: v.number(),
  name: v.string(),
  parentId: v.optional(v.id("assetFolders")),
});

async function folderOf(ctx: QueryCtx, folderId: Id<"assetFolders">) {
  const folder = await ctx.db.get(folderId);
  if (!folder) fail("NOT_FOUND", "Folder not found");
  return folder;
}

function checkName(name: string): string {
  const trimmed = name.trim().replace(/\s+/g, " ");
  if (!trimmed || trimmed.length > MAX_NAME_LENGTH || trimmed.includes("/")) {
    fail("VALIDATION_FAILED", `A folder name has 1 to ${MAX_NAME_LENGTH} characters and no "/"`, {
      field: "name",
    });
  }
  return trimmed;
}

/** Fails when a sibling already has the name (case-insensitively). */
async function assertNameFree(
  ctx: QueryCtx,
  environmentId: Id<"environments">,
  parentId: Id<"assetFolders"> | undefined,
  name: string,
  except?: Id<"assetFolders">,
) {
  const siblings = await ctx.db
    .query("assetFolders")
    .withIndex("by_env_parent", (q) =>
      q.eq("environmentId", environmentId).eq("parentId", parentId),
    )
    .collect();
  if (
    siblings.some(
      (sibling) => sibling._id !== except && sibling.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    fail("CONFLICT", `There's already a folder named "${name}" here`, { field: "name" });
  }
}

/** How many levels a folder sits below the root (top-level folders: 1). */
async function depthOf(ctx: QueryCtx, folderId: Id<"assetFolders"> | undefined): Promise<number> {
  let depth = 0;
  let current = folderId;
  while (current && depth <= MAX_FOLDER_DEPTH) {
    const folder: Doc<"assetFolders"> | null = await ctx.db.get(current);
    if (!folder) break;
    depth += 1;
    current = folder.parentId;
  }
  return depth;
}

/** How many levels of folders sit below a folder (none: 0). */
async function heightOf(ctx: QueryCtx, folder: Doc<"assetFolders">, limit: number) {
  if (limit <= 0) return 0;
  const children = await ctx.db
    .query("assetFolders")
    .withIndex("by_env_parent", (q) =>
      q.eq("environmentId", folder.environmentId).eq("parentId", folder._id),
    )
    .collect();
  let height = 0;
  for (const child of children) {
    height = Math.max(height, 1 + (await heightOf(ctx, child, limit - 1)));
  }
  return height;
}

/** Every folder of the environment; the Studio builds the tree. */
export const list = query({
  args: { environmentId: v.id("environments") },
  returns: v.array(folderV),
  handler: async (ctx, { environmentId }) => {
    const environment = await ctx.db.get(environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    await requirePermission(ctx, environment.projectId, "content:read");
    const folders = await ctx.db
      .query("assetFolders")
      .withIndex("by_env_parent", (q) => q.eq("environmentId", environmentId))
      .collect();
    return folders.map(({ _id, _creationTime, name, parentId }) => ({
      _id,
      _creationTime,
      name,
      ...(parentId ? { parentId } : {}),
    }));
  },
});

export const create = mutation({
  args: {
    environmentId: v.id("environments"),
    name: v.string(),
    parentId: v.optional(v.id("assetFolders")),
  },
  returns: v.id("assetFolders"),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "content:update");
    const name = checkName(args.name);
    if (args.parentId) {
      const parent = await folderOf(ctx, args.parentId);
      if (parent.environmentId !== environment._id) fail("NOT_FOUND", "Folder not found");
      if ((await depthOf(ctx, parent._id)) >= MAX_FOLDER_DEPTH) {
        fail("VALIDATION_FAILED", `Folders nest at most ${MAX_FOLDER_DEPTH} levels deep`);
      }
    }
    await assertNameFree(ctx, environment._id, args.parentId, name);
    return await ctx.db.insert("assetFolders", {
      projectId: environment.projectId,
      environmentId: environment._id,
      name,
      ...(args.parentId ? { parentId: args.parentId } : {}),
      createdBy: userId,
    });
  },
});

export const rename = mutation({
  args: { folderId: v.id("assetFolders"), name: v.string() },
  returns: v.null(),
  handler: async (ctx, args) => {
    const folder = await folderOf(ctx, args.folderId);
    await requirePermission(ctx, folder.projectId, "content:update");
    const name = checkName(args.name);
    await assertNameFree(ctx, folder.environmentId, folder.parentId, name, folder._id);
    await ctx.db.patch(folder._id, { name });
    return null;
  },
});

/** Moves a folder (with everything in it) into another folder, or to the root with null. */
export const move = mutation({
  args: {
    folderId: v.id("assetFolders"),
    parentId: v.union(v.id("assetFolders"), v.null()),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const folder = await folderOf(ctx, args.folderId);
    await requirePermission(ctx, folder.projectId, "content:update");
    const parentId = args.parentId ?? undefined;
    if (parentId) {
      const parent = await folderOf(ctx, parentId);
      if (parent.environmentId !== folder.environmentId) fail("NOT_FOUND", "Folder not found");
      // The new parent can't be the folder or inside it.
      let current: Id<"assetFolders"> | undefined = parent._id;
      for (let depth = 0; current && depth <= MAX_FOLDER_DEPTH + 1; depth += 1) {
        if (current === folder._id) fail("VALIDATION_FAILED", "A folder can't go inside itself");
        const next: Doc<"assetFolders"> | null = await ctx.db.get(current);
        current = next?.parentId;
      }
    }
    const depth =
      (await depthOf(ctx, parentId)) + 1 + (await heightOf(ctx, folder, MAX_FOLDER_DEPTH));
    if (depth > MAX_FOLDER_DEPTH) {
      fail("VALIDATION_FAILED", `Folders nest at most ${MAX_FOLDER_DEPTH} levels deep`);
    }
    await assertNameFree(ctx, folder.environmentId, parentId, folder.name, folder._id);
    await ctx.db.patch(folder._id, { parentId });
    return null;
  },
});

/** A name not taken among `parentId`'s children: `name`, else `name (2)`, `name (3)`, … */
async function freeName(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  parentId: Id<"assetFolders"> | undefined,
  name: string,
) {
  const siblings = await ctx.db
    .query("assetFolders")
    .withIndex("by_env_parent", (q) =>
      q.eq("environmentId", environmentId).eq("parentId", parentId),
    )
    .collect();
  const taken = new Set(siblings.map((sibling) => sibling.name.toLowerCase()));
  let candidate = name;
  for (let n = 2; taken.has(candidate.toLowerCase()); n += 1) candidate = `${name} (${n})`;
  return candidate;
}

/**
 * Deletes a folder. One holding assets or folders is only deleted with `moveContentsUp`, which
 * moves them into the folder's parent (renaming folders whose name is taken there).
 */
export const remove = mutation({
  args: { folderId: v.id("assetFolders"), moveContentsUp: v.optional(v.boolean()) },
  returns: v.null(),
  handler: async (ctx, args) => {
    const folder = await folderOf(ctx, args.folderId);
    await requirePermission(ctx, folder.projectId, "content:update");
    const [children, assets] = await Promise.all([
      ctx.db
        .query("assetFolders")
        .withIndex("by_env_parent", (q) =>
          q.eq("environmentId", folder.environmentId).eq("parentId", folder._id),
        )
        .collect(),
      ctx.db
        .query("assets")
        .withIndex("by_env_folder", (q) =>
          q.eq("environmentId", folder.environmentId).eq("folderId", folder._id),
        )
        .take(MAX_MOVED_ASSETS + 1),
    ]);
    if (children.length + assets.length > 0 && !args.moveContentsUp) {
      fail("CONFLICT", "The folder isn't empty: move its contents first, or move them up", {
        folders: children.length,
        assets: assets.length,
      });
    }
    if (assets.length > MAX_MOVED_ASSETS) {
      fail(
        "VALIDATION_FAILED",
        `Move the folder's assets elsewhere first (more than ${MAX_MOVED_ASSETS})`,
      );
    }
    await ctx.db.delete(folder._id);
    for (const child of children) {
      const name = await freeName(ctx, folder.environmentId, folder.parentId, child.name);
      await ctx.db.patch(child._id, { parentId: folder.parentId, name });
    }
    const now = Date.now();
    for (const asset of assets) {
      await ctx.db.patch(asset._id, { folderId: folder.parentId, updatedAt: now });
      await recordAssetChange(ctx, {
        environmentId: asset.environmentId,
        assetId: asset._id,
        action: "update",
      });
    }
    return null;
  },
});
