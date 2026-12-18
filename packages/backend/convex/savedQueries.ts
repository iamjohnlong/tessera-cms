import { type Infer, v } from "convex/values";
import type { Doc } from "./_generated/dataModel";
import { type Access, requirePermission } from "./lib/access";
import { fail } from "./lib/errors";
import { mutation, query } from "./lib/functions";
import { savedRequestV } from "./lib/playgroundSchema";
import { usernamesOf } from "./lib/users";

/**
 * Saved queries of the API playground (DX-03, docs/CONTENT-API.md#playground), per project.
 * Everyone who can read content keeps personal ones; shared ones, listed for the whole project,
 * take `settings:write` to create, change, share or delete. A saved query holds a request and
 * its read context, never who runs it: requests carrying credentials are refused.
 */

type SavedRequest = Infer<typeof savedRequestV>;

const MAX_PER_PROJECT = 500;
const MAX_TEXT = 100_000;
const MAX_PAIRS = 50;
const MAX_TAGS = 10;
/** Earlier requests kept per saved query. */
export const MAX_VERSIONS = 20;
const REST_METHODS = ["GET", "POST", "PUT", "PATCH", "DELETE"];

/** Headers that carry credentials: who runs a query is chosen in the playground, never saved. */
const CREDENTIAL_HEADERS = [
  "authorization",
  "proxy-authorization",
  "cookie",
  "x-zelto-proxy-secret",
];
/**
 * Zelto's secrets by prefix: API, preview and OAuth tokens, refresh tokens, SCIM tokens, and
 * the same kinds issued before the rename (`tsr_`, `tsrr_`, `tscim_`).
 */
const SECRET_PATTERN = /\b(?:zlt|zltr|zscim|tsr|tsrr|tscim)_[A-Za-z0-9_-]{16,}/;
const AUTH_SCHEME_PATTERN = /^\s*(?:bearer|basic)\s+\S/i;

const savedQueryV = v.object({
  _id: v.id("savedQueries"),
  name: v.string(),
  description: v.optional(v.string()),
  folder: v.optional(v.string()),
  tags: v.array(v.string()),
  shared: v.boolean(),
  /** Whether the caller saved it. */
  mine: v.boolean(),
  /** Whether the caller may change, share or delete it. */
  editable: v.boolean(),
  /** Its owner's username. */
  owner: v.union(v.string(), v.null()),
  request: savedRequestV,
  revision: v.number(),
  updatedAt: v.number(),
});

/** Whether someone may change a saved query: their own personal one, or any shared one with settings:write. */
const canManage = (row: { shared: boolean; ownerId: string }, access: Access) =>
  row.shared ? access.permissions.includes("settings:write") : row.ownerId === access.userId;

const refuse = (field: string, message: string): never =>
  fail("VALIDATION_FAILED", message, { field });

function checkDetails(args: {
  name: string;
  description?: string | undefined;
  folder?: string | undefined;
  tags: readonly string[];
}) {
  const name = args.name.trim();
  if (!name || name.length > 80) refuse("name", "Name the query (up to 80 characters)");
  const description = args.description?.trim();
  if (description && description.length > 500) {
    refuse("description", "Keep the description under 500 characters");
  }
  const folder = args.folder?.trim();
  if (folder && folder.length > 60) refuse("folder", "Keep the folder name under 60 characters");
  const tags = [...new Set(args.tags.map((tag) => tag.trim()).filter(Boolean))];
  if (tags.length > MAX_TAGS) refuse("tags", `A query has at most ${MAX_TAGS} tags`);
  if (tags.some((tag) => tag.length > 30)) refuse("tags", "Keep each tag under 30 characters");
  return {
    name,
    ...(description ? { description } : {}),
    ...(folder ? { folder } : {}),
    tags,
  };
}

/** Named pairs without their blank rows; `field` names them in errors. */
function checkPairs(pairs: readonly { name: string; value: string }[], field: string) {
  const kept = pairs
    .map((pair) => ({ name: pair.name.trim(), value: pair.value }))
    .filter((pair) => pair.name);
  if (kept.length > MAX_PAIRS) refuse(field, `At most ${MAX_PAIRS} ${field}`);
  return kept;
}

/**
 * The request as it's stored: trimmed, without blank rows, keys in one order (so two saves of
 * the same request compare equal). Fails VALIDATION_FAILED on a request that's incomplete, too
 * large or carries credentials.
 */
function checkRequest(request: SavedRequest): SavedRequest {
  const graphql = request.endpoint === "content" || request.endpoint === "management";
  if (graphql && !request.query.trim()) refuse("query", "The query is empty");
  const headers = checkPairs(request.headers ?? [], "headers");
  for (const header of headers) {
    if (
      CREDENTIAL_HEADERS.includes(header.name.toLowerCase()) ||
      AUTH_SCHEME_PATTERN.test(header.value)
    ) {
      refuse(
        "headers",
        `Remove the ${header.name} header: saved queries never store credentials. Choose who runs the query when you open it.`,
      );
    }
  }
  let rest: SavedRequest["rest"];
  if (!graphql) {
    if (!request.rest) refuse("rest", "The request is empty");
    const method = request.rest?.method.toUpperCase() ?? "GET";
    if (!REST_METHODS.includes(method)) refuse("rest", `${method} isn't a method of the API`);
    const path = request.rest?.path.trim() ?? "";
    if (!path.startsWith("/")) refuse("rest", "The path starts with /");
    const body = request.rest?.body;
    rest = {
      method,
      path,
      params: checkPairs(request.rest?.params ?? [], "parameters"),
      ...(body?.trim() ? { body } : {}),
    };
  }
  const context = request.context;
  const stored: SavedRequest = {
    endpoint: request.endpoint,
    query: graphql ? request.query : "",
    ...(graphql && request.variables?.trim() ? { variables: request.variables } : {}),
    ...(headers.length > 0 ? { headers } : {}),
    ...(rest ? { rest } : {}),
    ...(context
      ? {
          context: {
            ...(context.environment ? { environment: context.environment } : {}),
            ...(context.stage ? { stage: context.stage } : {}),
            ...(context.locales?.length ? { locales: context.locales } : {}),
            ...(context.segments?.length ? { segments: context.segments } : {}),
            ...(context.release ? { release: context.release } : {}),
            ...(context.stega ? { stega: true } : {}),
          },
        }
      : {}),
  };
  const text = JSON.stringify(stored);
  if (text.length > MAX_TEXT) refuse("query", "The request is too large to save");
  if (SECRET_PATTERN.test(text)) {
    refuse(
      "query",
      "The request contains an API token: saved queries never store secrets. Remove it, and choose who runs the query when you open it.",
    );
  }
  return stored;
}

function present(rows: Doc<"savedQueries">[], access: Access, owners: Map<string, string | null>) {
  return rows.map((row) => ({
    _id: row._id,
    name: row.name,
    ...(row.description ? { description: row.description } : {}),
    ...(row.folder ? { folder: row.folder } : {}),
    tags: row.tags,
    shared: row.shared,
    mine: row.ownerId === access.userId,
    editable: canManage(row, access),
    owner: owners.get(row.ownerId) ?? null,
    request: row.request,
    revision: row.revision,
    updatedAt: row.updatedAt,
  }));
}

/** The project's shared queries and the caller's own, by folder then name. */
export const list = query({
  args: { projectId: v.id("projects") },
  returns: v.array(savedQueryV),
  handler: async (ctx, { projectId }) => {
    const access = await requirePermission(ctx, projectId, "content:read");
    const rows = (
      await ctx.db
        .query("savedQueries")
        .withIndex("by_project", (q) => q.eq("projectId", projectId))
        .take(MAX_PER_PROJECT * 2)
    ).filter((row) => row.shared || row.ownerId === access.userId);
    const owners = await usernamesOf(
      ctx,
      rows.map((row) => row.ownerId),
    );
    return present(rows, access, owners).sort(
      (a, b) => (a.folder ?? "").localeCompare(b.folder ?? "") || a.name.localeCompare(b.name),
    );
  },
});

export const create = mutation({
  args: {
    projectId: v.id("projects"),
    name: v.string(),
    description: v.optional(v.string()),
    folder: v.optional(v.string()),
    tags: v.optional(v.array(v.string())),
    shared: v.boolean(),
    request: savedRequestV,
  },
  returns: v.id("savedQueries"),
  handler: async (ctx, args) => {
    const { userId } = await requirePermission(
      ctx,
      args.projectId,
      args.shared ? "settings:write" : "content:read",
    );
    const details = checkDetails({ ...args, tags: args.tags ?? [] });
    const request = checkRequest(args.request);
    const existing = await ctx.db
      .query("savedQueries")
      .withIndex("by_project", (q) => q.eq("projectId", args.projectId))
      .take(MAX_PER_PROJECT * 2);
    const counted = existing.filter((row) => (args.shared ? row.shared : row.ownerId === userId));
    if (counted.length >= MAX_PER_PROJECT) {
      fail("CONFLICT", `A project keeps up to ${MAX_PER_PROJECT} saved queries: delete some first`);
    }
    return await ctx.db.insert("savedQueries", {
      projectId: args.projectId,
      ownerId: userId,
      shared: args.shared,
      ...details,
      request,
      revision: 1,
      updatedAt: Date.now(),
      updatedBy: userId,
    });
  },
});

/**
 * Changes a saved query. A changed request keeps the earlier one as a version (the newest
 * `MAX_VERSIONS`). Sharing it, or changing a shared one, takes `settings:write`.
 */
export const update = mutation({
  args: {
    savedQueryId: v.id("savedQueries"),
    name: v.optional(v.string()),
    description: v.optional(v.union(v.string(), v.null())),
    folder: v.optional(v.union(v.string(), v.null())),
    tags: v.optional(v.array(v.string())),
    shared: v.optional(v.boolean()),
    request: v.optional(savedRequestV),
  },
  returns: v.null(),
  handler: async (ctx, args) => {
    const row = await ctx.db.get(args.savedQueryId);
    if (!row) fail("NOT_FOUND", "Saved query not found");
    const access = await requirePermission(ctx, row.projectId, "content:read");
    if (!row.shared && row.ownerId !== access.userId) fail("NOT_FOUND", "Saved query not found");
    const shared = args.shared ?? row.shared;
    if (!canManage({ ...row, shared: row.shared || shared }, access)) {
      fail(
        "FORBIDDEN",
        row.shared
          ? "Changing a shared query takes the Change settings permission"
          : "Sharing a query takes the Change settings permission",
      );
    }
    const details = checkDetails({
      name: args.name ?? row.name,
      description:
        args.description === undefined ? row.description : (args.description ?? undefined),
      folder: args.folder === undefined ? row.folder : (args.folder ?? undefined),
      tags: args.tags ?? row.tags,
    });
    const request = args.request ? checkRequest(args.request) : row.request;
    const changed = JSON.stringify(request) !== JSON.stringify(row.request);
    const versions = await ctx.db
      .query("savedQueryVersions")
      .withIndex("by_query_revision", (q) => q.eq("savedQueryId", row._id))
      .take(MAX_VERSIONS + 1);
    if (shared !== row.shared) {
      for (const version of versions) await ctx.db.patch(version._id, { shared });
    }
    if (changed) {
      await ctx.db.insert("savedQueryVersions", {
        projectId: row.projectId,
        savedQueryId: row._id,
        ownerId: row.ownerId,
        shared,
        revision: row.revision,
        request: row.request,
        savedBy: row.updatedBy,
        savedAt: row.updatedAt,
      });
      // Oldest first: drop what's past the newest MAX_VERSIONS, the new one included.
      for (const version of versions.slice(0, Math.max(0, versions.length + 1 - MAX_VERSIONS))) {
        await ctx.db.delete(version._id);
      }
    }
    await ctx.db.replace(row._id, {
      projectId: row.projectId,
      ownerId: row.ownerId,
      shared,
      ...details,
      request,
      revision: changed ? row.revision + 1 : row.revision,
      updatedAt: Date.now(),
      updatedBy: access.userId,
    });
    return null;
  },
});

export const remove = mutation({
  args: { savedQueryId: v.id("savedQueries") },
  returns: v.null(),
  handler: async (ctx, { savedQueryId }) => {
    const row = await ctx.db.get(savedQueryId);
    if (!row) fail("NOT_FOUND", "Saved query not found");
    const access = await requirePermission(ctx, row.projectId, "content:read");
    if (!row.shared && row.ownerId !== access.userId) fail("NOT_FOUND", "Saved query not found");
    if (!canManage(row, access)) {
      fail("FORBIDDEN", "Deleting a shared query takes the Change settings permission");
    }
    const versions = await ctx.db
      .query("savedQueryVersions")
      .withIndex("by_query_revision", (q) => q.eq("savedQueryId", row._id))
      .take(MAX_VERSIONS + 1);
    for (const version of versions) await ctx.db.delete(version._id);
    await ctx.db.delete(row._id);
    return null;
  },
});

/** A saved query's earlier requests, newest first. */
export const versions = query({
  args: { savedQueryId: v.id("savedQueries") },
  returns: v.array(
    v.object({
      revision: v.number(),
      request: savedRequestV,
      savedAt: v.number(),
      savedBy: v.union(v.string(), v.null()),
    }),
  ),
  handler: async (ctx, { savedQueryId }) => {
    const row = await ctx.db.get(savedQueryId);
    if (!row) fail("NOT_FOUND", "Saved query not found");
    const access = await requirePermission(ctx, row.projectId, "content:read");
    if (!row.shared && row.ownerId !== access.userId) fail("NOT_FOUND", "Saved query not found");
    const rows = await ctx.db
      .query("savedQueryVersions")
      .withIndex("by_query_revision", (q) => q.eq("savedQueryId", row._id))
      .order("desc")
      .take(MAX_VERSIONS);
    const names = await usernamesOf(
      ctx,
      rows.map((version) => version.savedBy),
    );
    return rows.map((version) => ({
      revision: version.revision,
      request: version.request,
      savedAt: version.savedAt,
      savedBy: names.get(version.savedBy) ?? null,
    }));
  },
});
