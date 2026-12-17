import type { SchemaConfig, SchemaOp } from "./_internal/core/index.js";
import { type ContentApi } from "./content.js";
import { type CloneRequest } from "./environments.js";
import type { Remote } from "./http.js";
import { type ChangesetStatus } from "./schema.js";
import { type SettingsChange, type SettingsSection } from "./settings.js";
import { type NewToken } from "./tokens.js";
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
export declare class ManagementClient {
    readonly remote: Remote;
    /** Entries over the REST Content API: get, list, create, update, upsert, publish, unpublish, delete. */
    readonly content: ContentApi;
    constructor(remote: Remote);
    /** The calling token, its project and environment. */
    viewer(): Promise<import("./tokens.js").Viewer>;
    /** Runs a GraphQL Management API operation and returns its data. */
    graphql<T>(query: string, variables?: Record<string, unknown>): Promise<T>;
    readonly schema: {
        get: () => Promise<import("./schema.js").RemoteSchema>;
        apply: (plan: {
            baseSchemaVersion: number;
            ops: SchemaOp[];
            title: string;
            confirmDestructive: boolean;
        }) => Promise<{
            changesetId: string;
            schemaVersion: number;
        }>;
        /**
         * The ops that make the live schema match `config` (`defineModel` & co., by apiId); keeps
         * what the config leaves out. See planSchemaConfig.
         */
        plan: (config: SchemaConfig) => Promise<import("./schema.js").SchemaPlan>;
        /** Plans `config` and applies it; sends nothing when there's nothing to change. */
        applyConfig: (config: SchemaConfig, options?: {
            title?: string;
            confirmDestructive?: boolean;
        }) => Promise<{
            changesetId: string | null;
            schemaVersion: number;
            ops: SchemaOp[];
        }>;
        /** The Content API's SDL, as the token sees it. */
        contentSdl: () => Promise<string>;
        /** The Management API's SDL. */
        managementSdl: () => Promise<string>;
        diff: (from: string, to: string) => Promise<import("./environments.js").SchemaDiff>;
        proposeDiff: (diff: {
            from: string;
            to: string;
            title?: string;
        }) => Promise<{
            changesetId: string | null;
            environment?: string;
            ops: number;
            destructive?: boolean;
        }>;
    };
    readonly changesets: {
        list: (status?: ChangesetStatus) => Promise<import("./schema.js").Changeset[]>;
        propose: (changes: {
            ops: SchemaOp[];
            title?: string;
        }) => Promise<import("./schema.js").Changeset>;
        apply: (id: string, confirmDestructive?: boolean) => Promise<{
            changeset: import("./schema.js").Changeset;
            schemaVersion: number;
        }>;
        discard: (id: string) => Promise<import("./schema.js").Changeset>;
    };
    readonly settings: {
        get: () => Promise<import("./settings.js").RemoteSettings>;
        apply: (plan: {
            base: Partial<Record<SettingsSection, string>>;
            changes: SettingsChange[];
            confirm: boolean;
        }) => Promise<{
            applied: number;
            hashes: Record<SettingsSection, string>;
        }>;
    };
    readonly tokens: {
        list: () => Promise<import("./tokens.js").ApiToken[]>;
        create: (token: NewToken) => Promise<{
            token: string;
            apiToken: import("./tokens.js").ApiToken;
        }>;
        revoke: (id: string) => Promise<{
            id: string;
            revoked: true;
        }>;
        setIpAllowlist: (id: string, ipAllowlist: string[]) => Promise<import("./tokens.js").ApiToken>;
    };
    readonly environments: {
        list: () => Promise<{
            environments: import("./environments.js").Environment[];
            aliases: import("./environments.js").Alias[];
        }>;
        clone: (clone: CloneRequest) => Promise<{
            environment: {
                id: string;
                apiId: string;
            };
            clone: import("./environments.js").EnvironmentClone;
        }>;
        cloneStatus: (id: string) => Promise<import("./environments.js").EnvironmentClone>;
        promote: (alias: string, environment: string) => Promise<{
            alias: string;
            environment: string;
            previousEnvironment: string | null;
        }>;
        rollback: (alias: string) => Promise<{
            alias: string;
            environment: string;
            previousEnvironment: string | null;
        }>;
    };
    readonly releases: {
        list: () => Promise<import("./releases.js").Release[]>;
        schedules: () => Promise<import("./releases.js").ScheduledAction[]>;
        run: (releaseId: string) => Promise<{
            id: string;
            status: "running";
        }>;
    };
}
