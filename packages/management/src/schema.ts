import type { SchemaOp, SchemaSnapshot } from "@tessera-cms/core";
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
