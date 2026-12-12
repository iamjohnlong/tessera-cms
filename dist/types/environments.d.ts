import type { SchemaOp } from "./_internal/core/index.js";
import { type Remote } from "./http.js";
export interface Environment {
    id: string;
    apiId: string;
    displayName: string;
    isPrimary: boolean;
    schemaVersion: number;
    aliases: string[];
}
export interface Alias {
    name: string;
    environment: string;
    previousEnvironment: string | null;
    updatedAt?: number;
}
export interface EnvironmentClone {
    id: string;
    status: "running" | "done" | "failed";
    phase: string;
    copied: Record<string, number>;
    error?: string;
}
/** What turns `to`'s schema into `from`'s, with one readable line per op. */
export interface SchemaDiff {
    from: string;
    to: string;
    toSchemaVersion: number;
    ops: SchemaOp[];
    changes: string[];
    destructive: boolean;
}
/** The project's environments and aliases. Needs content:read. */
export declare const listEnvironments: (remote: Remote) => Promise<{
    environments: Environment[];
    aliases: Alias[];
}>;
export interface CloneRequest {
    from: string;
    apiId: string;
    displayName?: string;
    includeContent?: boolean;
    includeVersions?: boolean;
}
/** Starts copying an environment into a new one. Needs settings:write. */
export declare const cloneEnvironment: (remote: Remote, clone: CloneRequest) => Promise<{
    environment: {
        id: string;
        apiId: string;
    };
    clone: EnvironmentClone;
}>;
export declare const cloneStatus: (remote: Remote, id: string) => Promise<EnvironmentClone>;
type AliasAnswer = {
    alias: string;
    environment: string;
    previousEnvironment: string | null;
};
/** Points an alias at an environment, creating it when new. Needs settings:write. */
export declare const promoteAlias: (remote: Remote, alias: string, environment: string) => Promise<AliasAnswer>;
/** Points an alias back at the environment it pointed at before. Needs settings:write. */
export declare const rollbackAlias: (remote: Remote, alias: string) => Promise<AliasAnswer>;
/** What would change in `to`'s schema to match `from`'s. Needs content:read. */
export declare const schemaDiff: (remote: Remote, from: string, to: string) => Promise<SchemaDiff>;
/** Saves `schemaDiff(from, to)` as a draft changeset in `to`. Needs schema:write. */
export declare const proposeSchemaDiff: (remote: Remote, diff: {
    from: string;
    to: string;
    title?: string;
}) => Promise<{
    changesetId: string | null;
    environment?: string;
    ops: number;
    destructive?: boolean;
}>;
export {};
