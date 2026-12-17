import { type SchemaConfig, type SchemaOp, type SchemaSnapshot } from "./_internal/core/index.js";
import { type Remote } from "./http.js";
export interface RemoteSchema {
    project: string | null;
    environment: string;
    schemaVersion: number;
    snapshot: SchemaSnapshot;
}
/** The token's environment's schema at its current version. Any valid token may read it. */
export declare const fetchSchema: (remote: Remote) => Promise<RemoteSchema>;
/**
 * Applies `ops` as a changeset made in code, only while the schema is still at
 * `baseSchemaVersion` (else STALE_CHANGESET); plans that delete or move content need
 * `confirmDestructive` (else CONFIRMATION_REQUIRED). Needs schema:write.
 */
export declare const applyPlan: (remote: Remote, plan: {
    baseSchemaVersion: number;
    ops: SchemaOp[];
    title: string;
    confirmDestructive: boolean;
}) => Promise<{
    changesetId: string;
    schemaVersion: number;
}>;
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
export declare function planSchemaConfig(remote: Remote, config: SchemaConfig): Promise<SchemaPlan>;
/**
 * Plans `config` (see planSchemaConfig) and applies the ops as a changeset made in code. With
 * nothing to change it sends nothing and answers `changesetId: null`. Needs schema:write.
 */
export declare function applySchemaConfig(remote: Remote, config: SchemaConfig, options?: {
    title?: string;
    confirmDestructive?: boolean;
}): Promise<{
    changesetId: string | null;
    schemaVersion: number;
    ops: SchemaOp[];
}>;
/** The Content API's GraphQL schema as SDL, as the token sees it. Needs content:read. */
export declare const fetchSdl: (remote: Remote) => Promise<string>;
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
export declare const listChangesets: (remote: Remote, status?: ChangesetStatus) => Promise<Changeset[]>;
/** Stores ops as a draft changeset for review; nothing changes until it's applied. */
export declare const proposeChangeset: (remote: Remote, changes: {
    ops: SchemaOp[];
    title?: string;
}) => Promise<Changeset>;
/** Applies a draft changeset; destructive ones need `confirmDestructive`. Needs schema:write. */
export declare const applyChangeset: (remote: Remote, id: string, confirmDestructive?: boolean) => Promise<{
    changeset: Changeset;
    schemaVersion: number;
}>;
export declare const discardChangeset: (remote: Remote, id: string) => Promise<Changeset>;
