import {
  getProjectTemplate,
  type ProjectTemplate,
  resolveSampleReferences,
  templateOps,
} from "@tessera-cms/core";
import type { Doc, Id } from "../_generated/dataModel";
import type { MutationCtx } from "../_generated/server";
import { applyChangeset, proposeChangeset } from "./changesets";
import { createEntry, publishEntry } from "./entryWrites";
import { fail } from "./errors";
import { getModelByApiId, loadSnapshot } from "./snapshot";

/** The starter template `id`, or VALIDATION_FAILED when there is none by that id. */
export function requireTemplate(id: string): ProjectTemplate {
  const template = getProjectTemplate(id);
  if (!template) fail("VALIDATION_FAILED", `There is no "${id}" template`);
  return template;
}

/**
 * Applies a starter template to a new environment: its schema as one changeset, then (with
 * `sampleContent`) its sample entries, published where the template says so.
 */
export async function applyTemplate(
  ctx: MutationCtx,
  args: {
    environmentId: Id<"environments">;
    userId: string;
    template: ProjectTemplate;
    sampleContent: boolean;
  },
): Promise<void> {
  const { template, userId } = args;
  const ops = templateOps(template);
  if (ops.length === 0) return;
  const loadEnvironment = async () => (await ctx.db.get(args.environmentId)) as Doc<"environments">;

  const changesetId = await proposeChangeset(ctx, {
    environment: await loadEnvironment(),
    userId,
    title: `Apply the ${template.name} template`,
    source: "ui",
    ops,
  });
  await applyChangeset(ctx, {
    changeset: (await ctx.db.get(changesetId)) as Doc<"schemaChangesets">,
    environment: await loadEnvironment(),
    userId,
    confirmDestructive: false,
  });
  if (!args.sampleContent) return;

  const environment = await loadEnvironment();
  const snapshot = await loadSnapshot(ctx, environment._id);
  const created: Record<string, Id<"entries">> = {};
  for (const sample of template.samples) {
    const model = getModelByApiId(snapshot, sample.model);
    const data = resolveSampleReferences(model, snapshot, sample.data, (key) => {
      const entryId = created[key];
      if (!entryId) fail("VALIDATION_FAILED", `Sample "${sample.key}" references "${key}" first`);
      return entryId;
    });
    const entryId = await createEntry(ctx, {
      environment,
      userId,
      modelApiId: sample.model,
      data,
    });
    created[sample.key] = entryId;
    if (sample.publish) {
      const entry = (await ctx.db.get(entryId)) as Doc<"entries">;
      await publishEntry(ctx, { entry, environment, userId });
    }
  }
}
