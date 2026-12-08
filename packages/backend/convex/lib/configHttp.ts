import type { HttpRouter } from "convex/server";
import { v } from "convex/values";
import { internal } from "../_generated/api";
import { settingsChangeV } from "./configSettings";
import { migrationCreateV, migrationWriteV } from "./migrations";
import { migrationCountsV } from "./migrationsSchema";
import { bodyOf, handler, type Run } from "./transferHttp";

/**
 * The management API's config-as-code and migration endpoints, for `tessera pull/plan/apply`
 * (settings) and `tessera migrate`. Like every management call they take an API token as
 * `Authorization: Bearer <token>` and answer errors as `{ error: { code, message, details? } }`.
 */
export function registerConfigRoutes(http: HttpRouter): void {
  const route = (method: "GET" | "POST", path: string, run: Run) =>
    http.route({ path: `/management/v1/${path}`, method, handler: handler(run) });

  route("GET", "settings", (ctx, token) => ctx.runQuery(internal.configAsCode.settings, { token }));
  route("POST", "settings/apply", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({
        base: v.record(v.string(), v.string()),
        changes: v.array(settingsChangeV),
        confirm: v.optional(v.boolean()),
      }),
      "{ base: { <section>: <hash> }, changes: [...], confirm? }",
    );
    return await ctx.runMutation(internal.configAsCode.apply, {
      token,
      base: body.base,
      changes: body.changes,
      confirm: body.confirm ?? false,
    });
  });

  route("GET", "migrations", (ctx, token) => ctx.runQuery(internal.migrations.runs, { token }));
  route("POST", "migrations/start", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({ name: v.string(), checksum: v.string(), force: v.optional(v.boolean()) }),
      "{ name, checksum, force? }",
    );
    return await ctx.runMutation(internal.migrations.start, {
      token,
      name: body.name,
      checksum: body.checksum,
      force: body.force ?? false,
    });
  });
  route("POST", "migrations/checkpoint", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({ runId: v.string(), checkpoint: v.string(), counts: migrationCountsV }),
      "{ runId, checkpoint, counts }",
    );
    return await ctx.runMutation(internal.migrations.checkpoint, { token, ...body });
  });
  route("POST", "migrations/finish", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({ runId: v.string(), counts: migrationCountsV }),
      "{ runId, counts }",
    );
    return await ctx.runMutation(internal.migrations.finish, { token, ...body });
  });
  route("GET", "migrations/entries", (ctx, token, request) => {
    const params = new URL(request.url).searchParams;
    return ctx.runQuery(internal.migrations.entries, {
      token,
      model: params.get("model") ?? "",
      cursor: params.get("cursor") || null,
      numItems: Number(params.get("limit")) || 50,
    });
  });
  route("POST", "migrations/write", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({ writes: v.array(migrationWriteV) }),
      "{ writes: [{ entryId, patches: [{ locale, data }], republish }] }",
    );
    return await ctx.runMutation(internal.migrations.write, { token, writes: body.writes });
  });
  route("POST", "migrations/create", async (ctx, token, request) => {
    const body = await bodyOf(
      request,
      v.object({ creates: v.array(migrationCreateV) }),
      "{ creates: [{ model, locale?, data, publish? }] }",
    );
    return await ctx.runMutation(internal.migrations.create, { token, creates: body.creates });
  });
}
