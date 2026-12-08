/* eslint-disable */
/**
 * Generated `api` utility.
 *
 * THIS CODE IS AUTOMATICALLY GENERATED.
 *
 * To regenerate, run `npx convex dev`.
 * @module
 */

import type * as apiTokens from "../apiTokens.js";
import type * as assets from "../assets.js";
import type * as assist from "../assist.js";
import type * as audit from "../audit.js";
import type * as auth from "../auth.js";
import type * as changesets from "../changesets.js";
import type * as comments from "../comments.js";
import type * as contentTable from "../contentTable.js";
import type * as copilot from "../copilot.js";
import type * as crons from "../crons.js";
import type * as dashboard from "../dashboard.js";
import type * as entries from "../entries.js";
import type * as entryCopies from "../entryCopies.js";
import type * as entryTemplates from "../entryTemplates.js";
import type * as environments from "../environments.js";
import type * as favorites from "../favorites.js";
import type * as findReplace from "../findReplace.js";
import type * as freezes from "../freezes.js";
import type * as graphql from "../graphql.js";
import type * as http from "../http.js";
import type * as instance from "../instance.js";
import type * as invitations from "../invitations.js";
import type * as lib_access from "../lib/access.js";
import type * as lib_ai from "../lib/ai.js";
import type * as lib_apiTokens from "../lib/apiTokens.js";
import type * as lib_audit from "../lib/audit.js";
import type * as lib_auth from "../lib/auth.js";
import type * as lib_changesets from "../lib/changesets.js";
import type * as lib_contentQuery from "../lib/contentQuery.js";
import type * as lib_copilotImport from "../lib/copilotImport.js";
import type * as lib_entryCopy from "../lib/entryCopy.js";
import type * as lib_entryStore from "../lib/entryStore.js";
import type * as lib_entryView from "../lib/entryView.js";
import type * as lib_entryWrites from "../lib/entryWrites.js";
import type * as lib_errors from "../lib/errors.js";
import type * as lib_freezes from "../lib/freezes.js";
import type * as lib_glossary from "../lib/glossary.js";
import type * as lib_graphqlMutations from "../lib/graphqlMutations.js";
import type * as lib_graphqlSchema from "../lib/graphqlSchema.js";
import type * as lib_mcp from "../lib/mcp.js";
import type * as lib_publicAccess from "../lib/publicAccess.js";
import type * as lib_publishing from "../lib/publishing.js";
import type * as lib_publishingSchema from "../lib/publishingSchema.js";
import type * as lib_rateLimits from "../lib/rateLimits.js";
import type * as lib_releasePerspective from "../lib/releasePerspective.js";
import type * as lib_releaseRuns from "../lib/releaseRuns.js";
import type * as lib_restApi from "../lib/restApi.js";
import type * as lib_roles from "../lib/roles.js";
import type * as lib_snapshot from "../lib/snapshot.js";
import type * as lib_stages from "../lib/stages.js";
import type * as lib_templates from "../lib/templates.js";
import type * as lib_transfer from "../lib/transfer.js";
import type * as lib_transferHttp from "../lib/transferHttp.js";
import type * as lib_trash from "../lib/trash.js";
import type * as lib_users from "../lib/users.js";
import type * as lib_versions from "../lib/versions.js";
import type * as lib_webhooks from "../lib/webhooks.js";
import type * as localization from "../localization.js";
import type * as maintenance from "../maintenance.js";
import type * as management from "../management.js";
import type * as members from "../members.js";
import type * as models from "../models.js";
import type * as notifications from "../notifications.js";
import type * as presence from "../presence.js";
import type * as presets from "../presets.js";
import type * as previews from "../previews.js";
import type * as projects from "../projects.js";
import type * as publicAccess from "../publicAccess.js";
import type * as releases from "../releases.js";
import type * as rest from "../rest.js";
import type * as roles from "../roles.js";
import type * as scheduling from "../scheduling.js";
import type * as stages from "../stages.js";
import type * as transfer from "../transfer.js";
import type * as translate from "../translate.js";
import type * as trash from "../trash.js";
import type * as users from "../users.js";
import type * as versions from "../versions.js";
import type * as views from "../views.js";
import type * as webhooks from "../webhooks.js";

import type {
  ApiFromModules,
  FilterApi,
  FunctionReference,
} from "convex/server";

declare const fullApi: ApiFromModules<{
  apiTokens: typeof apiTokens;
  assets: typeof assets;
  assist: typeof assist;
  audit: typeof audit;
  auth: typeof auth;
  changesets: typeof changesets;
  comments: typeof comments;
  contentTable: typeof contentTable;
  copilot: typeof copilot;
  crons: typeof crons;
  dashboard: typeof dashboard;
  entries: typeof entries;
  entryCopies: typeof entryCopies;
  entryTemplates: typeof entryTemplates;
  environments: typeof environments;
  favorites: typeof favorites;
  findReplace: typeof findReplace;
  freezes: typeof freezes;
  graphql: typeof graphql;
  http: typeof http;
  instance: typeof instance;
  invitations: typeof invitations;
  "lib/access": typeof lib_access;
  "lib/ai": typeof lib_ai;
  "lib/apiTokens": typeof lib_apiTokens;
  "lib/audit": typeof lib_audit;
  "lib/auth": typeof lib_auth;
  "lib/changesets": typeof lib_changesets;
  "lib/contentQuery": typeof lib_contentQuery;
  "lib/copilotImport": typeof lib_copilotImport;
  "lib/entryCopy": typeof lib_entryCopy;
  "lib/entryStore": typeof lib_entryStore;
  "lib/entryView": typeof lib_entryView;
  "lib/entryWrites": typeof lib_entryWrites;
  "lib/errors": typeof lib_errors;
  "lib/freezes": typeof lib_freezes;
  "lib/glossary": typeof lib_glossary;
  "lib/graphqlMutations": typeof lib_graphqlMutations;
  "lib/graphqlSchema": typeof lib_graphqlSchema;
  "lib/mcp": typeof lib_mcp;
  "lib/publicAccess": typeof lib_publicAccess;
  "lib/publishing": typeof lib_publishing;
  "lib/publishingSchema": typeof lib_publishingSchema;
  "lib/rateLimits": typeof lib_rateLimits;
  "lib/releasePerspective": typeof lib_releasePerspective;
  "lib/releaseRuns": typeof lib_releaseRuns;
  "lib/restApi": typeof lib_restApi;
  "lib/roles": typeof lib_roles;
  "lib/snapshot": typeof lib_snapshot;
  "lib/stages": typeof lib_stages;
  "lib/templates": typeof lib_templates;
  "lib/transfer": typeof lib_transfer;
  "lib/transferHttp": typeof lib_transferHttp;
  "lib/trash": typeof lib_trash;
  "lib/users": typeof lib_users;
  "lib/versions": typeof lib_versions;
  "lib/webhooks": typeof lib_webhooks;
  localization: typeof localization;
  maintenance: typeof maintenance;
  management: typeof management;
  members: typeof members;
  models: typeof models;
  notifications: typeof notifications;
  presence: typeof presence;
  presets: typeof presets;
  previews: typeof previews;
  projects: typeof projects;
  publicAccess: typeof publicAccess;
  releases: typeof releases;
  rest: typeof rest;
  roles: typeof roles;
  scheduling: typeof scheduling;
  stages: typeof stages;
  transfer: typeof transfer;
  translate: typeof translate;
  trash: typeof trash;
  users: typeof users;
  versions: typeof versions;
  views: typeof views;
  webhooks: typeof webhooks;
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
};
