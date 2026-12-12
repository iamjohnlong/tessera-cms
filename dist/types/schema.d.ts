import type { SchemaOp, SchemaSnapshot } from "./_internal/core/index.js";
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
