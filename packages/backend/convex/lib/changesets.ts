import {
  applyOps,
  hierarchySlugField,
  isDestructiveOp,
  SchemaError,
  type SchemaOp,
  type SchemaSnapshot,
  variantFields,
} from "@tessera/core";
import { internal } from "../_generated/api";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { audit } from "./audit";
import { cacheTag, enqueuePurge } from "./delivery";
import { fail } from "./errors";
import { assertRemoteFields } from "./remoteContent";
import { loadSnapshot, saveSnapshot } from "./snapshot";

/**
 * Schema changesets: ops proposed against one schema version, applied only while the schema is
 * still at that version, and only with confirmation when they delete or move content. The Studio,
 * the management API (the CLI) and agents all go through here.
 */

export function applyOrFail(snapshot: SchemaSnapshot, ops: SchemaOp[]): SchemaSnapshot {
  try {
    return applyOps(snapshot, ops);
  } catch (error) {
    if (error instanceof SchemaError) {
      fail(
        "INVALID_SCHEMA",
        "The schema change is invalid",
        error.issues.map((issue) => ({ ...issue })),
      );
    }
    throw error;
  }
}

/** Validates ops against the current schema (dry run) and stores them as a draft changeset. */
export async function proposeChangeset(
  ctx: MutationCtx,
  args: {
    environment: Doc<"environments">;
    userId: string;
    title: string;
    source: Doc<"schemaChangesets">["source"];
    ops: SchemaOp[];
  },
): Promise<Id<"schemaChangesets">> {
  const { environment, ops } = args;
  const snapshot = await loadSnapshot(ctx, environment._id);
  const after = applyOrFail(snapshot, ops);
  // Remote fields name a source and type of this environment (lib/remoteContent.ts).
  await assertRemoteFields(ctx, environment._id, after);
  return await ctx.db.insert("schemaChangesets", {
    projectId: environment.projectId,
    environmentId: environment._id,
    title: args.title,
    source: args.source,
    status: "draft",
    ops,
    baseSchemaVersion: environment.schemaVersion,
    destructive: ops.some((op) => isDestructiveOp(op, snapshot)),
    createdBy: args.userId,
  });
}

/**
 * Applies a draft changeset. Refused when the schema moved on since it was proposed, or when it
 * is destructive and not confirmed. Data clean-up runs afterwards in batched internal mutations.
 */
export async function applyChangeset(
  ctx: MutationCtx,
  args: {
    changeset: Doc<"schemaChangesets">;
    environment: Doc<"environments">;
    userId: string;
    confirmDestructive: boolean;
  },
): Promise<{ schemaVersion: number }> {
  const { changeset, environment, userId, confirmDestructive } = args;
  if (changeset.status !== "draft")
    fail("CONFLICT", `The changeset is already ${changeset.status}`);
  if (environment.schemaVersion !== changeset.baseSchemaVersion) {
    fail("STALE_CHANGESET", "The schema changed since this changeset was proposed", {
      baseSchemaVersion: changeset.baseSchemaVersion,
      schemaVersion: environment.schemaVersion,
    });
  }
  if (changeset.destructive && !confirmDestructive) {
    fail("CONFIRMATION_REQUIRED", "This changeset deletes or moves content; confirm to apply it");
  }

  const before = await loadSnapshot(ctx, environment._id);
  const after = applyOrFail(before, changeset.ops);
  await saveSnapshot(ctx, environment, after);
  const schemaVersion = environment.schemaVersion + 1;
  await ctx.db.patch(environment._id, { schemaVersion });
  await ctx.db.patch(changeset._id, {
    status: "applied",
    appliedBy: userId,
    appliedAt: Date.now(),
  });
  await audit(ctx, {
    projectId: environment.projectId,
    environmentId: environment._id,
    actorId: userId,
    action: "schema.apply",
    targetType: "schemaChangeset",
    targetId: changeset._id,
    details: { title: changeset.title, opCount: changeset.ops.length, schemaVersion },
  });
  await scheduleMaintenance(ctx, environment._id, before, after);
  // CDN purges (lib/delivery.ts): the API's shape changed, so every cached read may have.
  await enqueuePurge(ctx, environment._id, [cacheTag.environment(environment._id)], "schema.apply");
  return { schemaVersion };
}

/** Schedules the content clean-up that a schema change implies, from the net before/after diff. */
async function scheduleMaintenance(
  ctx: MutationCtx,
  environmentId: Id<"environments">,
  before: SchemaSnapshot,
  after: SchemaSnapshot,
): Promise<void> {
  const { maintenance } = internal;
  const afterModels = new Map(after.models.map((model) => [model.id, model]));
  for (const oldModel of before.models) {
    const newModel = afterModels.get(oldModel.id);
    if (!newModel) {
      await ctx.scheduler.runAfter(0, maintenance.purgeModel, {
        environmentId,
        modelId: oldModel.id,
        cursor: null,
      });
      continue;
    }
    const newFields = new Map(newModel.fields.map((field) => [field.id, field]));
    let searchChanged = false;
    for (const oldField of oldModel.fields) {
      const args = { environmentId, modelId: oldModel.id, fieldId: oldField.id, cursor: null };
      const newField = newFields.get(oldField.id);
      // A deleted field, or one whose type changed, keeps no compatible data.
      if (!newField || newField.type !== oldField.type) {
        await ctx.scheduler.runAfter(0, maintenance.purgeField, args);
        continue;
      }
      if (newField.searchable !== oldField.searchable) searchChanged = true;
      if (newField.localized !== oldField.localized) {
        await ctx.scheduler.runAfter(0, maintenance.relocalizeField, {
          ...args,
          toLocalized: newField.localized,
        });
      } else if (newField.filterable && !oldField.filterable) {
        await ctx.scheduler.runAfter(0, maintenance.reindexField, args);
      } else if (!newField.filterable && oldField.filterable) {
        await ctx.scheduler.runAfter(0, maintenance.purgeFieldIndex, args);
      }
    }
    if (searchChanged) {
      await ctx.scheduler.runAfter(0, maintenance.rebuildSearchText, {
        environmentId,
        modelId: oldModel.id,
        cursor: null,
      });
    }
    // Hierarchies (lib/hierarchy.ts): turned on or off, or a different slug field builds paths.
    const oldSlug = hierarchySlugField(oldModel);
    const newSlug = hierarchySlugField(newModel);
    if (
      Boolean(oldModel.hierarchical) !== Boolean(newModel.hierarchical) ||
      (newModel.hierarchical &&
        (oldSlug?.id !== newSlug?.id || oldSlug?.localized !== newSlug?.localized))
    ) {
      await ctx.scheduler.runAfter(0, internal.hierarchy.rebuildModel, {
        environmentId,
        modelId: oldModel.id,
        cursor: null,
      });
    }
    // Variants (convex/variants.ts): turned off, or fields stopped varying or changed locale.
    const varying = (model: typeof oldModel) =>
      variantFields(model)
        .map((field) => `${field.id}:${field.type}:${field.localized}`)
        .join(",");
    if (oldModel.variants && varying(oldModel) !== varying(newModel)) {
      await ctx.scheduler.runAfter(0, internal.variants.cleanModel, {
        environmentId,
        modelId: oldModel.id,
        cursor: null,
      });
    }
  }
  // A deleted taxonomy's terms go with it (convex/taxonomies.ts).
  const kept = new Set((after.taxonomies ?? []).map((taxonomy) => taxonomy.id));
  for (const taxonomy of before.taxonomies ?? []) {
    if (!kept.has(taxonomy.id)) {
      await ctx.scheduler.runAfter(0, internal.taxonomies.purgeTaxonomy, {
        environmentId,
        taxonomyId: taxonomy.id,
      });
    }
  }
}
