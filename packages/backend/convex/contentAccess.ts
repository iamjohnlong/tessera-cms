import type { FieldAccessLevel } from "@tessera-cms/core";
import { v } from "convex/values";
import { requirePermission } from "./lib/access";
import { actorGuard, localeData } from "./lib/contentRules";
import { fail } from "./lib/errors";
import { query } from "./lib/functions";
import { getModelByApiId, loadSnapshot } from "./lib/snapshot";

/**
 * What the signed-in member's content rules and field access let them do, for the Studio to
 * hide and disable what the server would refuse anyway (lib/contentRules.ts). The base
 * permissions (`content:*`) are the Studio's to check as before.
 */

const fieldsV = v.record(v.string(), v.union(v.literal("hidden"), v.literal("readOnly")));

/** A model's fields the member can't see (`hidden`) or change (`readOnly`), by apiId. */
export const forModel = query({
  args: { environmentId: v.id("environments"), modelApiId: v.string() },
  returns: v.object({ restricted: v.boolean(), fields: fieldsV }),
  handler: async (ctx, args) => {
    const environment = await ctx.db.get(args.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const snapshot = await loadSnapshot(ctx, environment._id);
    const model = getModelByApiId(snapshot, args.modelApiId);
    const guard = await actorGuard(ctx, environment, userId, snapshot);
    return { restricted: guard.restricted, fields: { ...guard.fields(model.id) } };
  },
});

/**
 * What the member may do with one entry in `locale`, as its content stands: edit its draft,
 * delete it, comment on it, and the stages they may publish it to or unpublish it from (among
 * all the environment's stages; the stage limits of lib/stages.ts apply on top).
 */
export const forEntry = query({
  args: { entryId: v.id("entries"), locale: v.string() },
  returns: v.object({
    restricted: v.boolean(),
    fields: fieldsV,
    update: v.boolean(),
    delete: v.boolean(),
    comment: v.boolean(),
    publish: v.array(v.string()),
    unpublish: v.array(v.string()),
  }),
  handler: async (ctx, args) => {
    const entry = await ctx.db.get(args.entryId);
    if (!entry) fail("NOT_FOUND", "Entry not found");
    const environment = await ctx.db.get(entry.environmentId);
    if (!environment) fail("NOT_FOUND", "Environment not found");
    const { userId } = await requirePermission(ctx, environment.projectId, "content:read");
    const guard = await actorGuard(ctx, environment, userId);
    const stages = environment.stages.map((stage) => stage.apiId).filter((s) => s !== "DRAFT");
    const model = guard.snapshot?.models.find((candidate) => candidate.id === entry.modelId);
    if (!guard.snapshot || !model) {
      return {
        restricted: false,
        fields: {},
        update: true,
        delete: true,
        comment: true,
        publish: stages,
        unpublish: stages,
      };
    }
    const target = { entry, model, snapshot: guard.snapshot };
    const draft = await localeData(ctx, { ...target, stage: "DRAFT" });
    const here = draft.find((doc) => doc.locale === args.locale);
    const allows = (
      action: "update" | "delete" | "comment" | "publish" | "unpublish",
      locale: string,
      data: Record<string, unknown> | undefined,
      stage?: string,
    ) => guard.allows(action, { modelId: model.id, locale, stage, data });
    const unpublish: string[] = [];
    for (const stage of stages) {
      const live = (await localeData(ctx, { ...target, stage })).find(
        (doc) => doc.locale === args.locale,
      );
      if (live && allows("unpublish", args.locale, live.data, stage)) unpublish.push(stage);
    }
    const fields: Record<string, FieldAccessLevel> = { ...guard.fields(model.id) };
    return {
      restricted: true,
      fields,
      // A locale without a draft yet is judged on what it would start from.
      update: allows("update", args.locale, here?.data ?? draft[0]?.data),
      delete: draft.every((doc) => allows("delete", doc.locale, doc.data)),
      comment: draft.some((doc) => allows("comment", doc.locale, doc.data)),
      publish: here
        ? stages.filter((stage) => allows("publish", args.locale, here.data, stage))
        : [],
      unpublish,
    };
  },
});
