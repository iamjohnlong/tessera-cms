import type { AppManifest } from "@tessera-cms/app-sdk/manifest";
import { defineTable } from "convex/server";
import { type Infer, v } from "convex/values";

/**
 * Tables of the App Framework (EXT-01, convex/apps.ts, docs/APPS.md). `schema.ts` spreads them
 * in. A manifest is stored as `@tessera-cms/app-sdk/manifest` checked it when it was fetched.
 */

export const appLocationV = v.object({
  type: v.union(
    v.literal("field"),
    v.literal("fieldCell"),
    v.literal("sidebar"),
    v.literal("page"),
    v.literal("dashboard"),
    v.literal("entryAction"),
    v.literal("bulkAction"),
  ),
  path: v.string(),
  title: v.optional(v.string()),
  fieldTypes: v.optional(v.array(v.string())),
  lists: v.optional(v.boolean()),
  height: v.optional(v.number()),
  models: v.optional(v.array(v.string())),
});

export const appConfigValueV = v.union(v.string(), v.number(), v.boolean());

export const appConfigFieldV = v.object({
  key: v.string(),
  label: v.string(),
  type: v.union(
    v.literal("string"),
    v.literal("text"),
    v.literal("number"),
    v.literal("boolean"),
    v.literal("select"),
  ),
  description: v.optional(v.string()),
  required: v.optional(v.boolean()),
  options: v.optional(v.array(v.object({ value: v.string(), label: v.string() }))),
  default: v.optional(appConfigValueV),
});

export const appScopeV = v.union(
  v.literal("content:read"),
  v.literal("content:create"),
  v.literal("content:update"),
  v.literal("content:delete"),
  v.literal("content:publish"),
  v.literal("assets:read"),
  v.literal("schema:read"),
);

export const appManifestV = v.object({
  id: v.string(),
  name: v.string(),
  description: v.optional(v.string()),
  icon: v.optional(v.string()),
  baseUrl: v.string(),
  version: v.optional(v.string()),
  permissions: v.array(appScopeV),
  locations: v.array(appLocationV),
  config: v.optional(v.array(appConfigFieldV)),
});

// The stored manifest is exactly the SDK's: a change to either shows up here as a type error.
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const sameManifest: Same<Infer<typeof appManifestV>, AppManifest> = true;
void sameManifest;

export const appTables = {
  /**
   * An app installed in a project. `scopes` are what was granted on install: the manifest's
   * permissions the installer held. `tokenId` is the installation's API token ("App: <name>"),
   * absent once revoked from the API tokens list.
   */
  appInstallations: defineTable({
    projectId: v.id("projects"),
    manifestUrl: v.string(),
    manifest: appManifestV,
    config: v.record(v.string(), appConfigValueV),
    scopes: v.array(appScopeV),
    /** The environments it's available in. */
    environmentIds: v.array(v.id("environments")),
    tokenId: v.optional(v.id("apiTokens")),
    installedBy: v.string(),
    updatedAt: v.number(),
  })
    .index("by_project", ["projectId"])
    .index("by_project_app", ["projectId", "manifest.id"]),

  /**
   * A field edited by an app's field location (its "Appearance"). Keyed by stable model and
   * field ids, so it holds in every environment the field and the app are in.
   */
  appFieldAssignments: defineTable({
    projectId: v.id("projects"),
    installationId: v.id("appInstallations"),
    modelId: v.string(),
    fieldId: v.string(),
    assignedBy: v.string(),
  })
    .index("by_project_field", ["projectId", "modelId", "fieldId"])
    .index("by_installation", ["installationId"]),
};
