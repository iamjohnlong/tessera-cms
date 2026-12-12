import type { SchemaOp } from "@tessera-cms/core";
import {
  type CloneRequest,
  cloneEnvironment,
  cloneStatus,
  listEnvironments,
  promoteAlias,
  proposeSchemaDiff,
  rollbackAlias,
  schemaDiff,
} from "./environments";
import { fetchManagementSdl, managementGraphql } from "./graphql";
import type { Remote } from "./http";
import { listReleases, listSchedules, runRelease } from "./releases";
import {
  applyChangeset,
  applyPlan,
  type ChangesetStatus,
  discardChangeset,
  fetchSchema,
  fetchSdl,
  listChangesets,
  proposeChangeset,
} from "./schema";
import {
  applySettings,
  fetchSettings,
  type SettingsChange,
  type SettingsSection,
} from "./settings";
import {
  createToken,
  fetchViewer,
  listTokens,
  type NewToken,
  revokeToken,
  setTokenIpAllowlist,
} from "./tokens";

/**
 * The Management API as one object, bound to a deployment and a token:
 *
 * ```ts
 * const tessera = new ManagementClient({ url: process.env.TESSERA_URL, token: process.env.TESSERA_TOKEN });
 * const { snapshot } = await tessera.schema.get();
 * ```
 *
 * Each method is also exported as a function taking the `Remote` first (`fetchSchema(remote)`).
 * Refused calls throw an ApiError with the API's error code.
 */
export class ManagementClient {
  constructor(readonly remote: Remote) {}

  /** The calling token, its project and environment. */
  viewer() {
    return fetchViewer(this.remote);
  }

  /** Runs a GraphQL Management API operation and returns its data. */
  graphql<T>(query: string, variables?: Record<string, unknown>) {
    return managementGraphql<T>(this.remote, query, variables);
  }

  readonly schema = {
    get: () => fetchSchema(this.remote),
    apply: (plan: {
      baseSchemaVersion: number;
      ops: SchemaOp[];
      title: string;
      confirmDestructive: boolean;
    }) => applyPlan(this.remote, plan),
    /** The Content API's SDL, as the token sees it. */
    contentSdl: () => fetchSdl(this.remote),
    /** The Management API's SDL. */
    managementSdl: () => fetchManagementSdl(this.remote),
    diff: (from: string, to: string) => schemaDiff(this.remote, from, to),
    proposeDiff: (diff: { from: string; to: string; title?: string }) =>
      proposeSchemaDiff(this.remote, diff),
  };

  readonly changesets = {
    list: (status?: ChangesetStatus) => listChangesets(this.remote, status),
    propose: (changes: { ops: SchemaOp[]; title?: string }) =>
      proposeChangeset(this.remote, changes),
    apply: (id: string, confirmDestructive = false) =>
      applyChangeset(this.remote, id, confirmDestructive),
    discard: (id: string) => discardChangeset(this.remote, id),
  };

  readonly settings = {
    get: () => fetchSettings(this.remote),
    apply: (plan: {
      base: Partial<Record<SettingsSection, string>>;
      changes: SettingsChange[];
      confirm: boolean;
    }) => applySettings(this.remote, plan),
  };

  readonly tokens = {
    list: () => listTokens(this.remote),
    create: (token: NewToken) => createToken(this.remote, token),
    revoke: (id: string) => revokeToken(this.remote, id),
    setIpAllowlist: (id: string, ipAllowlist: string[]) =>
      setTokenIpAllowlist(this.remote, id, ipAllowlist),
  };

  readonly environments = {
    list: () => listEnvironments(this.remote),
    clone: (clone: CloneRequest) => cloneEnvironment(this.remote, clone),
    cloneStatus: (id: string) => cloneStatus(this.remote, id),
    promote: (alias: string, environment: string) => promoteAlias(this.remote, alias, environment),
    rollback: (alias: string) => rollbackAlias(this.remote, alias),
  };

  readonly releases = {
    list: () => listReleases(this.remote),
    schedules: () => listSchedules(this.remote),
    run: (releaseId: string) => runRelease(this.remote, releaseId),
  };
}
