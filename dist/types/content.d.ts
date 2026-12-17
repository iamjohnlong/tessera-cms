import { type Remote } from "./http.js";
/**
 * The REST Content API (`/rest/v1/*`, docs/CONTENT-API.md#rest-api): entries of the token's
 * environment. A collection is its REST path segment: `posts` for a model, the singleton's own
 * name (`resume`) for a singleton, which takes no id.
 *
 * Writes answer the entry read back from its draft (or the stage it was published to), so a
 * token that writes content also needs content:read on the DRAFT stage.
 */
/** A taxonomy-style model's place in its tree (docs/TAXONOMIES.md). */
export interface EntryHierarchy {
    parent: string | null;
    ancestors: string[];
    path: string | null;
}
/** A variant of an entry (docs/VARIANTS.md). */
export interface EntryVariant {
    id: string;
    name: string | null;
    segments: string[];
    updatedAt: string | null;
}
/** An entry as the REST API answers it; `T` is its fields, e.g. a generated type. */
export interface Entry<T = Record<string, unknown>> {
    id: string;
    /** The model's API ID. */
    model: string;
    stage: string;
    locale: string;
    createdAt: string | null;
    updatedAt: string | null;
    publishedAt: string | null;
    localizations: string[];
    documentInStages: string[];
    fields: T;
    /** On hierarchical models. */
    hierarchy?: EntryHierarchy;
    /** On models with variants, for a read with `segments`: the variant shown (null: none). */
    variant?: EntryVariant | null;
    /** On models with variants, for a read with `variants`. */
    variants?: (EntryVariant & {
        fields: Partial<T>;
    })[];
}
export interface ReadOptions {
    /** The stage to read; the token's first stage by default. */
    stage?: string;
    /** The locale, or a fallback chain; without it the `Tessera-Locales` header's, then the default. */
    locale?: string | readonly string[];
    /** The field apiIds to answer; all of them by default. */
    select?: readonly string[];
    /** How many levels of references and assets to expand (0–2, default 0). */
    populate?: 0 | 1 | 2;
    /** Variants: the reader's segments; the matching variant's values fill `fields`. */
    segments?: readonly string[];
    /** Variants: list the entry's variants targeting these segments, or all of them with `"*"`. */
    variants?: readonly string[] | "*";
}
export interface ListOptions extends ReadOptions {
    /** A filter with the GraphQL where keys, e.g. `{ title_starts_with: "H" }`. */
    where?: Record<string, unknown>;
    /** A GraphQL orderBy value, e.g. `publishedAt_DESC`. */
    orderBy?: string;
    first?: number;
    last?: number;
    skip?: number;
    /** A page's `endCursor`, to read the next one. */
    after?: string;
    /** A page's `startCursor`, with `last`, to read the previous one. */
    before?: string;
    /** Add `meta.count` and `meta.countCapped`. */
    count?: boolean;
    /** Order by distance from a point, for location fields. */
    distanceFrom?: {
        latitude: number;
        longitude: number;
    };
}
export interface PageInfo {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
}
/** One page of a collection. */
export interface EntryList<T = Record<string, unknown>> {
    data: Entry<T>[];
    meta: {
        /** Set when paging forwards; `last` instead when paging backwards. */
        first?: number;
        last?: number;
        skip: number;
        pageInfo: PageInfo;
        /** With `count: true`. */
        count?: number;
        countCapped?: boolean;
    };
}
export interface WriteOptions {
    /** The locale localized fields are written in; the environment's default otherwise. */
    locale?: string;
}
export interface PublishOptions {
    /** The stage to publish to (any but DRAFT); PUBLISHED by default. */
    to?: string;
    /** The locales to publish; all of the entry's by default. */
    locales?: readonly string[];
}
export interface UnpublishOptions {
    /** The stage to take the entry out of; PUBLISHED by default. */
    from?: string;
    /** The locales to unpublish; all of them by default. */
    locales?: readonly string[];
}
/** What a publish answers. */
export interface PublishResult<T = Record<string, unknown>> {
    /** The entry as the target stage now holds it. */
    data: Entry<T>;
    /**
     * The target stage already held exactly the draft's content for these locales: nothing was
     * written (no revision, version, audit entry or webhook).
     */
    unchanged: boolean;
}
/**
 * Reads one entry, or a singleton without `id`; null when there's none (404 NOT_FOUND, which
 * an unknown collection answers too). Needs content:read on the stage read.
 */
export declare function getEntry<T = Record<string, unknown>>(remote: Remote, collection: string, id: string, options?: ReadOptions): Promise<Entry<T> | null>;
export declare function getEntry<T = Record<string, unknown>>(remote: Remote, collection: string, options?: ReadOptions): Promise<Entry<T> | null>;
/** Reads one page of a collection. Needs content:read on the stage read. */
export declare const listEntries: <T = Record<string, unknown>>(remote: Remote, collection: string, options?: ListOptions) => Promise<EntryList<T>>;
/**
 * Creates a draft from `fields` and answers it. Needs content:create (and content:read on
 * DRAFT). Component items get new ids.
 */
export declare const createEntry: <T = Record<string, unknown>>(remote: Remote, collection: string, fields: Partial<T>, options?: WriteOptions) => Promise<Entry<T>>;
/**
 * Changes an entry's draft and answers it: fields left out keep their values; a component
 * field sent replaces its items, and items without `id` get new ids. Needs content:update
 * (and content:read on DRAFT).
 */
export declare const updateEntry: <T = Record<string, unknown>>(remote: Remote, collection: string, id: string, fields: Partial<T>, options?: WriteOptions) => Promise<Entry<T>>;
/**
 * Creates a singleton's draft, or changes it as updateEntry does, and answers it. Needs
 * content:create when it doesn't exist yet, content:update when it does (and content:read on
 * DRAFT).
 */
export declare const upsertSingleton: <T = Record<string, unknown>>(remote: Remote, collection: string, fields: Partial<T>, options?: WriteOptions) => Promise<Entry<T>>;
/**
 * Publishes an entry's draft (a singleton without `id`) and answers it as the target stage
 * holds it, with `unchanged: true` when that stage already held the same content. Needs
 * content:publish on the target stage.
 */
export declare function publishEntry<T = Record<string, unknown>>(remote: Remote, collection: string, id: string, options?: PublishOptions): Promise<PublishResult<T>>;
export declare function publishEntry<T = Record<string, unknown>>(remote: Remote, collection: string, options?: PublishOptions): Promise<PublishResult<T>>;
/**
 * Takes an entry (a singleton without `id`) out of a stage and answers its draft. Needs
 * content:publish.
 */
export declare function unpublishEntry<T = Record<string, unknown>>(remote: Remote, collection: string, id: string, options?: UnpublishOptions): Promise<Entry<T>>;
export declare function unpublishEntry<T = Record<string, unknown>>(remote: Remote, collection: string, options?: UnpublishOptions): Promise<Entry<T>>;
/**
 * Moves an entry (a singleton without `id`) to the trash, restorable for 30 days. Needs
 * content:delete.
 */
export declare function deleteEntry(remote: Remote, collection: string, id?: string): Promise<void>;
/** The content methods bound to a remote: `ManagementClient`'s `content`. */
export interface ContentApi {
    /** See getEntry. Needs content:read. */
    get<T = Record<string, unknown>>(collection: string, id: string, options?: ReadOptions): Promise<Entry<T> | null>;
    get<T = Record<string, unknown>>(collection: string, options?: ReadOptions): Promise<Entry<T> | null>;
    /** See listEntries. Needs content:read. */
    list<T = Record<string, unknown>>(collection: string, options?: ListOptions): Promise<EntryList<T>>;
    /** See createEntry. Needs content:create. */
    create<T = Record<string, unknown>>(collection: string, fields: Partial<T>, options?: WriteOptions): Promise<Entry<T>>;
    /** See updateEntry. Needs content:update. */
    update<T = Record<string, unknown>>(collection: string, id: string, fields: Partial<T>, options?: WriteOptions): Promise<Entry<T>>;
    /** See upsertSingleton. Needs content:create or content:update. */
    upsert<T = Record<string, unknown>>(collection: string, fields: Partial<T>, options?: WriteOptions): Promise<Entry<T>>;
    /** See publishEntry. Needs content:publish. */
    publish<T = Record<string, unknown>>(collection: string, id: string, options?: PublishOptions): Promise<PublishResult<T>>;
    publish<T = Record<string, unknown>>(collection: string, options?: PublishOptions): Promise<PublishResult<T>>;
    /** See unpublishEntry. Needs content:publish. */
    unpublish<T = Record<string, unknown>>(collection: string, id: string, options?: UnpublishOptions): Promise<Entry<T>>;
    unpublish<T = Record<string, unknown>>(collection: string, options?: UnpublishOptions): Promise<Entry<T>>;
    /** See deleteEntry. Needs content:delete. */
    delete(collection: string, id?: string): Promise<void>;
}
/** The content methods bound to `remote`, for `ManagementClient`. */
export declare function createContentApi(remote: Remote): ContentApi;
