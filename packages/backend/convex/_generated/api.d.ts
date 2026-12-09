/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as agentRuns from "../agentRuns.js";
import type * as agentSuggestions from "../agentSuggestions.js";
import type * as aiUsage from "../aiUsage.js";
import type * as apiDocs from "../apiDocs.js";
import type * as apiTokens from "../apiTokens.js";
import type * as assetAi from "../assetAi.js";
import type * as assetFiles from "../assetFiles.js";
import type * as assetFolders from "../assetFolders.js";
import type * as assetSearches from "../assetSearches.js";
import type * as assetTags from "../assetTags.js";
import type * as assetUsages from "../assetUsages.js";
import type * as assets from "../assets.js";
import type * as assist from "../assist.js";
import type * as audit from "../audit.js";
import type * as auth from "../auth.js";
import type * as brandKit from "../brandKit.js";
import type * as changes from "../changes.js";
import type * as changesets from "../changesets.js";
import type * as comments from "../comments.js";
import type * as configAsCode from "../configAsCode.js";
import type * as contentAccess from "../contentAccess.js";
import type * as contentAgents from "../contentAgents.js";
import type * as contentTable from "../contentTable.js";
import type * as copilot from "../copilot.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as delivery from "../delivery.js";
import type * as entries from "../entries.js";
import type * as entryCopies from "../entryCopies.js";
import type * as entryTemplates from "../entryTemplates.js";
import type * as environmentClones from "../environmentClones.js";
import type * as environments from "../environments.js";
import type * as environmentsManagement from "../environmentsManagement.js";
import type * as externalSearch from "../externalSearch.js";
import type * as favorites from "../favorites.js";
import type * as findReplace from "../findReplace.js";
import type * as freezes from "../freezes.js";
import type * as graphql from "../graphql.js";
import type * as hierarchy from "../hierarchy.js";
import type * as http from "../http.js";
import type * as instance from "../instance.js";
import type * as instanceAudit from "../instanceAudit.js";
import type * as invitations from "../invitations.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_agentPresets from "../lib/agentPresets.js";
import type * as lib_agentRuns from "../lib/agentRuns.js";
import type * as lib_agentWork from "../lib/agentWork.js";
import type * as lib_agentsSchema from "../lib/agentsSchema.js";
import type * as lib_ai from "../lib/ai.js";
import type * as lib_aiBudgets from "../lib/aiBudgets.js";
import type * as lib_apiExtrasSchema from "../lib/apiExtrasSchema.js";
import type * as lib_apiTokens from "../lib/apiTokens.js";
import type * as lib_assetLibrary from "../lib/assetLibrary.js";
import type * as lib_assetUrls from "../lib/assetUrls.js";
import type * as lib_assetUsage from "../lib/assetUsage.js";
import type * as lib_assetsHttp from "../lib/assetsHttp.js";
import type * as lib_assetsSchema from "../lib/assetsSchema.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_brandKit from "../lib/brandKit.js";
import type * as lib_changes from "../lib/changes.js";
import type * as lib_changesGraphql from "../lib/changesGraphql.js";
import type * as lib_changesets from "../lib/changesets.js";
import type * as lib_configHttp from "../lib/configHttp.js";
import type * as lib_configSettings from "../lib/configSettings.js";
import type * as lib_contentQuery from "../lib/contentQuery.js";
import type * as lib_contentRules from "../lib/contentRules.js";
import type * as lib_copilotImport from "../lib/copilotImport.js";
import type * as lib_delivery from "../lib/delivery.js";
import type * as lib_deliverySchema from "../lib/deliverySchema.js";
import type * as lib_directory from "../lib/directory.js";
import type * as lib_embeddings from "../lib/embeddings.js";
import type * as lib_entryCopy from "../lib/entryCopy.js";
import type * as lib_entryStore from "../lib/entryStore.js";
import type * as lib_entryView from "../lib/entryView.js";
import type * as lib_entryWrites from "../lib/entryWrites.js";
import type * as lib_environmentClone from "../lib/environmentClone.js";
import type * as lib_environments from "../lib/environments.js";
import type * as lib_environmentsHttp from "../lib/environmentsHttp.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_externalSearch from "../lib/externalSearch.js";
import type * as lib_externalSearchHttp from "../lib/externalSearchHttp.js";
import type * as lib_externalSearchSchema from "../lib/externalSearchSchema.js";
import type * as lib_freezes from "../lib/freezes.js";
import type * as lib_glossary from "../lib/glossary.js";
import type * as lib_graphqlMutations from "../lib/graphqlMutations.js";
import type * as lib_graphqlSchema from "../lib/graphqlSchema.js";
import type * as lib_hierarchy from "../lib/hierarchy.js";
import type * as lib_mcp from "../lib/mcp.js";
import type * as lib_migrations from "../lib/migrations.js";
import type * as lib_migrationsSchema from "../lib/migrationsSchema.js";
import type * as lib_oidc from "../lib/oidc.js";
import type * as lib_persistedQueries from "../lib/persistedQueries.js";
import type * as lib_publicAccess from "../lib/publicAccess.js";
import type * as lib_publishing from "../lib/publishing.js";
import type * as lib_publishingSchema from "../lib/publishingSchema.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_releasePerspective from "../lib/releasePerspective.js";
import type * as lib_releaseRuns from "../lib/releaseRuns.js";
import type * as lib_remoteCalls from "../lib/remoteCalls.js";
import type * as lib_remoteContent from "../lib/remoteContent.js";
import type * as lib_remoteFetch from "../lib/remoteFetch.js";
import type * as lib_remoteGraphql from "../lib/remoteGraphql.js";
import type * as lib_remotePresets from "../lib/remotePresets.js";
import type * as lib_remoteResolve from "../lib/remoteResolve.js";
import type * as lib_remoteSchema from "../lib/remoteSchema.js";
import type * as lib_remoteSdl from "../lib/remoteSdl.js";
import type * as lib_restApi from "../lib/restApi.js";
import type * as lib_roles from "../lib/roles.js";
import type * as lib_scim from "../lib/scim.js";
import type * as lib_scimHttp from "../lib/scimHttp.js";
import type * as lib_searchAdapters_algolia from "../lib/searchAdapters/algolia.js";
import type * as lib_searchAdapters_index from "../lib/searchAdapters/index.js";
import type * as lib_searchAdapters_meilisearch from "../lib/searchAdapters/meilisearch.js";
import type * as lib_searchAdapters_types from "../lib/searchAdapters/types.js";
import type * as lib_searchAdapters_typesense from "../lib/searchAdapters/typesense.js";
import type * as lib_searchMapping from "../lib/searchMapping.js";
import type * as lib_secrets from "../lib/secrets.js";
import type * as lib_semantic from "../lib/semantic.js";
import type * as lib_semanticGraphql from "../lib/semanticGraphql.js";
import type * as lib_semanticSchema from "../lib/semanticSchema.js";
import type * as lib_semanticSearch from "../lib/semanticSearch.js";
import type * as lib_snapshot from "../lib/snapshot.js";
import type * as lib_sso from "../lib/sso.js";
import type * as lib_ssoHttp from "../lib/ssoHttp.js";
import type * as lib_ssoSchema from "../lib/ssoSchema.js";
import type * as lib_stages from "../lib/stages.js";
import type * as lib_stega from "../lib/stega.js";
import type * as lib_taxonomies from "../lib/taxonomies.js";
import type * as lib_taxonomiesSchema from "../lib/taxonomiesSchema.js";
import type * as lib_taxonomyGraphql from "../lib/taxonomyGraphql.js";
import type * as lib_templates from "../lib/templates.js";
import type * as lib_transfer from "../lib/transfer.js";
import type * as lib_transferHttp from "../lib/transferHttp.js";
import type * as lib_trash from "../lib/trash.js";
import type * as lib_usageSchema from "../lib/usageSchema.js";
import type * as lib_users from "../lib/users.js";
import type * as lib_versions from "../lib/versions.js";
import type * as lib_webhooks from "../lib/webhooks.js";
import type * as lib_workflowMoves from "../lib/workflowMoves.js";
import type * as lib_workflows from "../lib/workflows.js";
import type * as lib_workflowsSchema from "../lib/workflowsSchema.js";
import type * as localization from "../localization.js";
import type * as maintenance from "../maintenance.js";
import type * as management from "../management.js";
import type * as members from "../members.js";
import type * as migrations from "../migrations.js";
import type * as models from "../models.js";
import type * as notifications from "../notifications.js";
import type * as organization from "../organization.js";
import type * as persistedQueries from "../persistedQueries.js";
import type * as presence from "../presence.js";
import type * as presets from "../presets.js";
import type * as previews from "../previews.js";
import type * as projects from "../projects.js";
import type * as publicAccess from "../publicAccess.js";
import type * as releases from "../releases.js";
import type * as remoteSources from "../remoteSources.js";
import type * as rest from "../rest.js";
import type * as roles from "../roles.js";
import type * as scheduling from "../scheduling.js";
import type * as schemaHealth from "../schemaHealth.js";
import type * as schemaImport from "../schemaImport.js";
import type * as scim from "../scim.js";
import type * as semantic from "../semantic.js";
import type * as sso from "../sso.js";
import type * as stages from "../stages.js";
import type * as taxonomies from "../taxonomies.js";
import type * as transfer from "../transfer.js";
import type * as translate from "../translate.js";
import type * as trash from "../trash.js";
import type * as usage from "../usage.js";
import type * as users from "../users.js";
import type * as versions from "../versions.js";
import type * as views from "../views.js";
import type * as webhooks from "../webhooks.js";
import type * as workflows from "../workflows.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  agentRuns: typeof agentRuns;
  agentSuggestions: typeof agentSuggestions;
  aiUsage: typeof aiUsage;
  apiDocs: typeof apiDocs;
  apiTokens: typeof apiTokens;
  assetAi: typeof assetAi;
  assetFiles: typeof assetFiles;
  assetFolders: typeof assetFolders;
  assetSearches: typeof assetSearches;
  assetTags: typeof assetTags;
  assetUsages: typeof assetUsages;
  assets: typeof assets;
  assist: typeof assist;
  audit: typeof audit;
  auth: typeof auth;
  brandKit: typeof brandKit;
  changes: typeof changes;
  changesets: typeof changesets;
  comments: typeof comments;
  configAsCode: typeof configAsCode;
  contentAccess: typeof contentAccess;
  contentAgents: typeof contentAgents;
  contentTable: typeof contentTable;
  copilot: typeof copilot;
  crons: typeof crons;
  dashboard: typeof dashboard;
  delivery: typeof delivery;
  entries: typeof entries;
  entryCopies: typeof entryCopies;
  entryTemplates: typeof entryTemplates;
  environmentClones: typeof environmentClones;
  environments: typeof environments;
  environmentsManagement: typeof environmentsManagement;
  externalSearch: typeof externalSearch;
  favorites: typeof favorites;
  findReplace: typeof findReplace;
  freezes: typeof freezes;
  graphql: typeof graphql;
  hierarchy: typeof hierarchy;
  http: typeof http;
  instance: typeof instance;
  instanceAudit: typeof instanceAudit;
  invitations: typeof invitations;
  "lib/access": typeof lib_access;
  "lib/agentPresets": typeof lib_agentPresets;
  "lib/agentRuns": typeof lib_agentRuns;
  "lib/agentWork": typeof lib_agentWork;
  "lib/agentsSchema": typeof lib_agentsSchema;
  "lib/ai": typeof lib_ai;
  "lib/aiBudgets": typeof lib_aiBudgets;
  "lib/apiExtrasSchema": typeof lib_apiExtrasSchema;
  "lib/apiTokens": typeof lib_apiTokens;
  "lib/assetLibrary": typeof lib_assetLibrary;
  "lib/assetUrls": typeof lib_assetUrls;
  "lib/assetUsage": typeof lib_assetUsage;
  "lib/assetsHttp": typeof lib_assetsHttp;
  "lib/assetsSchema": typeof lib_assetsSchema;
  "lib/audit": typeof lib_audit;
  "lib/auth": typeof lib_auth;
  "lib/brandKit": typeof lib_brandKit;
  "lib/changes": typeof lib_changes;
  "lib/changesGraphql": typeof lib_changesGraphql;
  "lib/changesets": typeof lib_changesets;
  "lib/configHttp": typeof lib_configHttp;
  "lib/configSettings": typeof lib_configSettings;
  "lib/contentQuery": typeof lib_contentQuery;
  "lib/contentRules": typeof lib_contentRules;
  "lib/copilotImport": typeof lib_copilotImport;
  "lib/delivery": typeof lib_delivery;
  "lib/deliverySchema": typeof lib_deliverySchema;
  "lib/directory": typeof lib_directory;
  "lib/embeddings": typeof lib_embeddings;
  "lib/entryCopy": typeof lib_entryCopy;
  "lib/entryStore": typeof lib_entryStore;
  "lib/entryView": typeof lib_entryView;
  "lib/entryWrites": typeof lib_entryWrites;
  "lib/environmentClone": typeof lib_environmentClone;
  "lib/environments": typeof lib_environments;
  "lib/environmentsHttp": typeof lib_environmentsHttp;
  "lib/errors": typeof lib_errors;
  "lib/externalSearch": typeof lib_externalSearch;
  "lib/externalSearchHttp": typeof lib_externalSearchHttp;
  "lib/externalSearchSchema": typeof lib_externalSearchSchema;
  "lib/freezes": typeof lib_freezes;
  "lib/glossary": typeof lib_glossary;
  "lib/graphqlMutations": typeof lib_graphqlMutations;
  "lib/graphqlSchema": typeof lib_graphqlSchema;
  "lib/hierarchy": typeof lib_hierarchy;
  "lib/mcp": typeof lib_mcp;
  "lib/migrations": typeof lib_migrations;
  "lib/migrationsSchema": typeof lib_migrationsSchema;
  "lib/oidc": typeof lib_oidc;
  "lib/persistedQueries": typeof lib_persistedQueries;
  "lib/publicAccess": typeof lib_publicAccess;
  "lib/publishing": typeof lib_publishing;
  "lib/publishingSchema": typeof lib_publishingSchema;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/releasePerspective": typeof lib_releasePerspective;
  "lib/releaseRuns": typeof lib_releaseRuns;
  "lib/remoteCalls": typeof lib_remoteCalls;
  "lib/remoteContent": typeof lib_remoteContent;
  "lib/remoteFetch": typeof lib_remoteFetch;
  "lib/remoteGraphql": typeof lib_remoteGraphql;
  "lib/remotePresets": typeof lib_remotePresets;
  "lib/remoteResolve": typeof lib_remoteResolve;
  "lib/remoteSchema": typeof lib_remoteSchema;
  "lib/remoteSdl": typeof lib_remoteSdl;
  "lib/restApi": typeof lib_restApi;
  "lib/roles": typeof lib_roles;
  "lib/scim": typeof lib_scim;
  "lib/scimHttp": typeof lib_scimHttp;
  "lib/searchAdapters/algolia": typeof lib_searchAdapters_algolia;
  "lib/searchAdapters/index": typeof lib_searchAdapters_index;
  "lib/searchAdapters/meilisearch": typeof lib_searchAdapters_meilisearch;
  "lib/searchAdapters/types": typeof lib_searchAdapters_types;
  "lib/searchAdapters/typesense": typeof lib_searchAdapters_typesense;
  "lib/searchMapping": typeof lib_searchMapping;
  "lib/secrets": typeof lib_secrets;
  "lib/semantic": typeof lib_semantic;
  "lib/semanticGraphql": typeof lib_semanticGraphql;
  "lib/semanticSchema": typeof lib_semanticSchema;
  "lib/semanticSearch": typeof lib_semanticSearch;
  "lib/snapshot": typeof lib_snapshot;
  "lib/sso": typeof lib_sso;
  "lib/ssoHttp": typeof lib_ssoHttp;
  "lib/ssoSchema": typeof lib_ssoSchema;
  "lib/stages": typeof lib_stages;
  "lib/stega": typeof lib_stega;
  "lib/taxonomies": typeof lib_taxonomies;
  "lib/taxonomiesSchema": typeof lib_taxonomiesSchema;
  "lib/taxonomyGraphql": typeof lib_taxonomyGraphql;
  "lib/templates": typeof lib_templates;
  "lib/transfer": typeof lib_transfer;
  "lib/transferHttp": typeof lib_transferHttp;
  "lib/trash": typeof lib_trash;
  "lib/usageSchema": typeof lib_usageSchema;
  "lib/users": typeof lib_users;
  "lib/versions": typeof lib_versions;
  "lib/webhooks": typeof lib_webhooks;
  "lib/workflowMoves": typeof lib_workflowMoves;
  "lib/workflows": typeof lib_workflows;
  "lib/workflowsSchema": typeof lib_workflowsSchema;
  localization: typeof localization;
  maintenance: typeof maintenance;
  management: typeof management;
  members: typeof members;
  migrations: typeof migrations;
  models: typeof models;
  notifications: typeof notifications;
  organization: typeof organization;
  persistedQueries: typeof persistedQueries;
  presence: typeof presence;
  presets: typeof presets;
  previews: typeof previews;
  projects: typeof projects;
  publicAccess: typeof publicAccess;
  releases: typeof releases;
  remoteSources: typeof remoteSources;
  rest: typeof rest;
  roles: typeof roles;
  scheduling: typeof scheduling;
  schemaHealth: typeof schemaHealth;
  schemaImport: typeof schemaImport;
  scim: typeof scim;
  semantic: typeof semantic;
  sso: typeof sso;
  stages: typeof stages;
  taxonomies: typeof taxonomies;
  transfer: typeof transfer;
  translate: typeof translate;
  trash: typeof trash;
  usage: typeof usage;
  users: typeof users;
  versions: typeof versions;
  views: typeof views;
  webhooks: typeof webhooks;
  workflows: typeof workflows;
}>;

/**
 * A utility for referencing Convex functions in your app's public API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = api.myModule.myFunction;
 * ```
 */
export declare const api: FilterApi<
  typeof fullApi,
  FunctionReference<any, "public">
>;

/**
 * A utility for referencing Convex functions in your app's internal API.
 *
 * Usage:
 * ```js
 * const myFunctionReference = internal.myModule.myFunction;
 * ```
 */
export declare const internal: FilterApi<
  typeof fullApi,
  FunctionReference<any, "internal">
>;

export declare const components: {
  auth: import("@convex-dev/auth/_generated/component.js").ComponentApi<"auth">;
  authPassword: import("@convex-dev/auth/components/password/_generated/component.js").ComponentApi<"authPassword">;
  authUsername: import("@convex-dev/auth/components/username/_generated/component.js").ComponentApi<"authUsername">;
  authPasskey: import("@convex-dev/auth/components/passkey/_generated/component.js").ComponentApi<"authPasskey">;
  authEmail: import("@convex-dev/auth/components/email/_generated/component.js").ComponentApi<"authEmail">;
  resend: import("@convex-dev/resend/_generated/component.js").ComponentApi<"resend">;
  authGithub: import("@convex-dev/auth/components/github/_generated/component.js").ComponentApi<"authGithub">;
  authGoogle: import("@convex-dev/auth/components/google/_generated/component.js").ComponentApi<"authGoogle">;
  authDiscord: import("@convex-dev/auth/components/discord/_generated/component.js").ComponentApi<"authDiscord">;
  authApple: import("@convex-dev/auth/components/apple/_generated/component.js").ComponentApi<"authApple">;
  agent: import("@convex-dev/agent/_generated/component.js").ComponentApi<"agent">;
  rateLimiter: import("@convex-dev/rate-limiter/_generated/component.js").ComponentApi<"rateLimiter">;
  rag: import("@convex-dev/rag/_generated/component.js").ComponentApi<"rag">;
};
