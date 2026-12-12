import type { SchemaOp } from "@tessera-cms/core";
import { call, post, type Remote } from "./http";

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
export const listEnvironments = (remote: Remote) =>
  call<{ environments: Environment[]; aliases: Alias[] }>(remote, "/management/v1/environments");

export interface CloneRequest {
  from: string;
  apiId: string;
  displayName?: string;
  includeContent?: boolean;
  includeVersions?: boolean;
}

/** Starts copying an environment into a new one. Needs settings:write. */
export const cloneEnvironment = (remote: Remote, clone: CloneRequest) =>
  post<{ environment: { id: string; apiId: string }; clone: EnvironmentClone }>(
    remote,
    "environments/clone",
    clone,
  );

export const cloneStatus = async (remote: Remote, id: string) =>
  (
    await call<{ clone: EnvironmentClone }>(
      remote,
      `/management/v1/environments/clone?id=${encodeURIComponent(id)}`,
    )
  ).clone;

type AliasAnswer = { alias: string; environment: string; previousEnvironment: string | null };

/** Points an alias at an environment, creating it when new. Needs settings:write. */
export const promoteAlias = (remote: Remote, alias: string, environment: string) =>
  post<AliasAnswer>(remote, "aliases/promote", { alias, environment });

/** Points an alias back at the environment it pointed at before. Needs settings:write. */
export const rollbackAlias = (remote: Remote, alias: string) =>
  post<AliasAnswer>(remote, "aliases/rollback", { alias });

/** What would change in `to`'s schema to match `from`'s. Needs content:read. */
export const schemaDiff = (remote: Remote, from: string, to: string) =>
  call<SchemaDiff>(remote, `/management/v1/schema/diff?${new URLSearchParams({ from, to })}`);

/** Saves `schemaDiff(from, to)` as a draft changeset in `to`. Needs schema:write. */
export const proposeSchemaDiff = (
  remote: Remote,
  diff: { from: string; to: string; title?: string },
) =>
  post<{ changesetId: string | null; environment?: string; ops: number; destructive?: boolean }>(
    remote,
    "schema/diff",
    diff,
  );
