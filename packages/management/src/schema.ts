import {
  migrationValuesOf,
  planSchema,
  resolveConfig,
  type SchemaConfig,
  type SchemaOp,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { call, fetchText, post, type Remote } from "./http";

export interface RemoteSchema {
  project: string | null;
  environment: string;
  schemaVersion: number;
  snapshot: SchemaSnapshot;
}

/** The token's environment's schema at its current version. Any valid token may read it. */
export const fetchSchema = (remote: Remote) => call<RemoteSchema>(remote, "/management/v1/schema");

/**
 * Applies `ops` as a changeset made in code, only while the schema is still at
 * `baseSchemaVersion` (else STALE_CHANGESET); plans that delete or move content need
 * `confirmDestructive` (else CONFIRMATION_REQUIRED). Needs schema:write.
 */
export const applyPlan = (
  remote: Remote,
  plan: { baseSchemaVersion: number; ops: SchemaOp[]; title: string; confirmDestructive: boolean },
) =>
  call<{ changesetId: string; schemaVersion: number }>(remote, "/management/v1/schema/apply", {
    method: "POST",
    body: JSON.stringify(plan),
  });

export interface SchemaPlan {
  /** The schema version the plan was made against; `apply` is refused once it moves on. */
  baseSchemaVersion: number;
  ops: SchemaOp[];
  /** The ops that delete or move content; applying them needs `confirmDestructive`. */
  destructive: SchemaOp[];
}

/**
 * The ops that make the live schema match `config` (the `{ models, enumerations?, taxonomies? }`
 * of `defineConfig`, named by apiId), matched to the live schema by id, else apiId, as
 * `tessera plan` does. Unlike `tessera.config.ts`, the config needn't be the whole schema: models,
 * fields, groups, enumerations, values and taxonomies it leaves out are kept, and its fields may
 * name live ones by apiId. A declared element is described in full: what it leaves unset takes
 * the defaults. Fields' `migrationValue`s ride on the ops that make them required. Throws a
 * ConfigError for a name it can't resolve, and a SchemaError when the result is invalid, before
 * anything is sent. Any valid token may plan.
 */
export async function planSchemaConfig(remote: Remote, config: SchemaConfig): Promise<SchemaPlan> {
  const live = await fetchSchema(remote);
  const desired = resolveConfig(config, live.snapshot, { keepUndeclared: true });
  const { ops, destructive } = planSchema(
    live.snapshot,
    desired,
    migrationValuesOf(config, desired),
  );
  return { baseSchemaVersion: live.schemaVersion, ops, destructive };
}

/**
 * Plans `config` (see planSchemaConfig) and applies the ops as a changeset made in code. With
 * nothing to change it sends nothing and answers `changesetId: null`. Needs schema:write.
 */
export async function applySchemaConfig(
  remote: Remote,
  config: SchemaConfig,
  options: { title?: string; confirmDestructive?: boolean } = {},
): Promise<{ changesetId: string | null; schemaVersion: number; ops: SchemaOp[] }> {
  const plan = await planSchemaConfig(remote, config);
  if (plan.ops.length === 0) {
    return { changesetId: null, schemaVersion: plan.baseSchemaVersion, ops: [] };
  }
  const applied = await applyPlan(remote, {
    baseSchemaVersion: plan.baseSchemaVersion,
    ops: plan.ops,
    title: options.title ?? `Schema from code: ${plan.ops.length} change(s)`,
    confirmDestructive: options.confirmDestructive ?? false,
  });
  return { ...applied, ops: plan.ops };
}

/** The Content API's GraphQL schema as SDL, as the token sees it. Needs content:read. */
export const fetchSdl = (remote: Remote) => fetchText(remote, "/graphql/schema.graphql");

export type ChangesetStatus = "draft" | "applied" | "discarded";

export interface Changeset {
  id: string;
  title: string;
  source: "ui" | "code" | "agent";
  status: ChangesetStatus;
  destructive: boolean;
  baseSchemaVersion: number;
  ops: SchemaOp[];
  createdAt: string;
  appliedAt: string | null;
}

/** The environment's latest 50 changesets, newest first. Needs schema:write or content:read. */
export const listChangesets = async (remote: Remote, status?: ChangesetStatus) =>
  (
    await call<{ changesets: Changeset[] }>(
      remote,
      `/management/v1/changesets${status ? `?status=${status}` : ""}`,
    )
  ).changesets;

/** Stores ops as a draft changeset for review; nothing changes until it's applied. */
export const proposeChangeset = (remote: Remote, changes: { ops: SchemaOp[]; title?: string }) =>
  post<Changeset>(remote, "changesets", changes);

/** Applies a draft changeset; destructive ones need `confirmDestructive`. Needs schema:write. */
export const applyChangeset = (remote: Remote, id: string, confirmDestructive = false) =>
  post<{ changeset: Changeset; schemaVersion: number }>(remote, "changesets/apply", {
    id,
    confirmDestructive,
  });

export const discardChangeset = (remote: Remote, id: string) =>
  post<Changeset>(remote, "changesets/discard", { id });
