import { brandKitV, schemaSnapshotV } from "@tessera-cms/core";
import { defineTable } from "convex/server";
import { v } from "convex/values";
import { bundleEntryV, bundleTermV } from "./transferSchema";
import { workflowStepV } from "./workflowsSchema";

/**
 * Tables of project clones and saved project templates (ORG-03, convex/projectClones.ts,
 * convex/savedTemplates.ts, docs/PROJECTS.md). `schema.ts` spreads them in.
 */

/** An environment's locales and stages, as a saved template keeps them. */
export const templateSettingsV = v.object({
  defaultLocale: v.string(),
  locales: v.array(
    v.object({ code: v.string(), displayName: v.string(), fallbacks: v.array(v.string()) }),
  ),
  stages: v.array(
    v.object({
      apiId: v.string(),
      displayName: v.string(),
      color: v.string(),
      system: v.boolean(),
    }),
  ),
});

export const templateWorkflowV = v.object({
  name: v.string(),
  modelIds: v.array(v.string()),
  steps: v.array(workflowStepV),
  overrideRoleKeys: v.array(v.string()),
  /** Per-locale workflows (L10N-07): the template's locales come along, so these stay valid. */
  locales: v.optional(v.array(v.string())),
  perLocale: v.optional(v.boolean()),
});

export const projectCopyTables = {
  /**
   * A clone of a whole project into a new one: each environment is copied by its own
   * environment clone job (`environmentClones`, lib/environmentClone.ts), listed here.
   */
  projectClones: defineTable({
    sourceProjectId: v.id("projects"),
    targetProjectId: v.id("projects"),
    includeContent: v.boolean(),
    includeVersions: v.boolean(),
    environments: v.array(
      v.object({
        sourceEnvironmentId: v.id("environments"),
        targetEnvironmentId: v.id("environments"),
        cloneId: v.id("environmentClones"),
      }),
    ),
    createdBy: v.string(),
  })
    .index("by_target", ["targetProjectId"])
    .index("by_source", ["sourceProjectId"]),

  /**
   * A project template saved from an environment, offered in "New project" next to the starter
   * templates: its schema (stable ids kept), locales, stages, brand kit and workflows, and
   * optionally its entries and taxonomy terms as sample content (bundle shapes, by apiId).
   */
  savedTemplates: defineTable({
    name: v.string(),
    description: v.optional(v.string()),
    /** Where it was saved from, as it was named then. */
    sourceName: v.string(),
    settings: templateSettingsV,
    schema: schemaSnapshotV,
    brandKit: v.optional(brandKitV),
    workflows: v.array(templateWorkflowV),
    samples: v.array(bundleEntryV),
    terms: v.array(bundleTermV),
    createdBy: v.string(),
  }),
};
