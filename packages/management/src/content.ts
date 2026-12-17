import { ApiError, call, type Remote } from "./http";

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
  variants?: (EntryVariant & { fields: Partial<T> })[];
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
  distanceFrom?: { latitude: number; longitude: number };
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

/** `/rest/v1/<collection>[/<id>][/<action>]`, each segment URL-encoded. */
function restPath(collection: string, id?: string, action?: string, query?: URLSearchParams) {
  const segments = [collection, id, action].filter((segment) => segment !== undefined);
  const path = `/rest/v1/${segments.map(encodeURIComponent).join("/")}`;
  const search = query?.toString();
  return search ? `${path}?${search}` : path;
}

const list = (value: string | readonly string[]) =>
  typeof value === "string" ? value : value.join(",");

function readQuery(options: ReadOptions = {}): URLSearchParams {
  const query = new URLSearchParams();
  if (options.stage !== undefined) query.set("stage", options.stage);
  if (options.locale !== undefined) query.set("locale", list(options.locale));
  if (options.select !== undefined) query.set("select", list(options.select));
  if (options.populate !== undefined) query.set("populate", String(options.populate));
  if (options.segments !== undefined) query.set("segments", list(options.segments));
  if (options.variants !== undefined) query.set("variants", list(options.variants));
  return query;
}

function listQuery(options: ListOptions = {}): URLSearchParams {
  const query = readQuery(options);
  if (options.where !== undefined) query.set("where", JSON.stringify(options.where));
  if (options.orderBy !== undefined) query.set("orderBy", options.orderBy);
  for (const key of ["first", "last", "skip"] as const) {
    const value = options[key];
    if (value !== undefined) query.set(key, String(value));
  }
  if (options.after !== undefined) query.set("after", options.after);
  if (options.before !== undefined) query.set("before", options.before);
  if (options.count !== undefined) query.set("count", String(options.count));
  if (options.distanceFrom !== undefined) {
    const { latitude, longitude } = options.distanceFrom;
    query.set("distanceFrom", `${latitude},${longitude}`);
  }
  return query;
}

function writeQuery(options: WriteOptions = {}): URLSearchParams {
  const query = new URLSearchParams();
  if (options.locale !== undefined) query.set("locale", options.locale);
  return query;
}

/** Splits `(id, options)` or, for a singleton, `(options)`. */
function idAndOptions<O>(idOrOptions: string | O | undefined, options: O | undefined) {
  return typeof idOrOptions === "string"
    ? { id: idOrOptions, options }
    : { id: undefined, options: idOrOptions };
}

/**
 * Reads one entry, or a singleton without `id`; null when there's none (404 NOT_FOUND, which
 * an unknown collection answers too). Needs content:read on the stage read.
 */
export function getEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  id: string,
  options?: ReadOptions,
): Promise<Entry<T> | null>;
export function getEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  options?: ReadOptions,
): Promise<Entry<T> | null>;
export async function getEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  idOrOptions?: string | ReadOptions,
  maybeOptions?: ReadOptions,
): Promise<Entry<T> | null> {
  const { id, options } = idAndOptions(idOrOptions, maybeOptions);
  try {
    const answer = await call<{ data: Entry<T> }>(
      remote,
      restPath(collection, id, undefined, readQuery(options)),
    );
    return answer.data;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404 && error.code === "NOT_FOUND") {
      return null;
    }
    throw error;
  }
}

/** Reads one page of a collection. Needs content:read on the stage read. */
export const listEntries = <T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  options?: ListOptions,
) => call<EntryList<T>>(remote, restPath(collection, undefined, undefined, listQuery(options)));

/**
 * Creates a draft from `fields` and answers it. Needs content:create (and content:read on
 * DRAFT). Component items get new ids.
 */
export const createEntry = async <T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  fields: Partial<T>,
  options?: WriteOptions,
) =>
  (
    await call<{ data: Entry<T> }>(
      remote,
      restPath(collection, undefined, undefined, writeQuery(options)),
      { method: "POST", body: JSON.stringify(fields) },
    )
  ).data;

/**
 * Changes an entry's draft and answers it: fields left out keep their values; a component
 * field sent replaces its items, and items without `id` get new ids. Needs content:update
 * (and content:read on DRAFT).
 */
export const updateEntry = async <T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  id: string,
  fields: Partial<T>,
  options?: WriteOptions,
) =>
  (
    await call<{ data: Entry<T> }>(
      remote,
      restPath(collection, id, undefined, writeQuery(options)),
      { method: "PATCH", body: JSON.stringify(fields) },
    )
  ).data;

/**
 * Creates a singleton's draft, or changes it as updateEntry does, and answers it. Needs
 * content:create when it doesn't exist yet, content:update when it does (and content:read on
 * DRAFT).
 */
export const upsertSingleton = async <T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  fields: Partial<T>,
  options?: WriteOptions,
) =>
  (
    await call<{ data: Entry<T> }>(
      remote,
      restPath(collection, undefined, undefined, writeQuery(options)),
      { method: "PUT", body: JSON.stringify(fields) },
    )
  ).data;

/**
 * Publishes an entry's draft (a singleton without `id`) and answers it as the target stage
 * holds it, with `unchanged: true` when that stage already held the same content. Needs
 * content:publish on the target stage.
 */
export function publishEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  id: string,
  options?: PublishOptions,
): Promise<PublishResult<T>>;
export function publishEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  options?: PublishOptions,
): Promise<PublishResult<T>>;
export function publishEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  idOrOptions?: string | PublishOptions,
  maybeOptions?: PublishOptions,
): Promise<PublishResult<T>> {
  const { id, options } = idAndOptions(idOrOptions, maybeOptions);
  return call<PublishResult<T>>(remote, restPath(collection, id, "publish"), {
    method: "POST",
    body: JSON.stringify(options ?? {}),
  });
}

/**
 * Takes an entry (a singleton without `id`) out of a stage and answers its draft. Needs
 * content:publish.
 */
export function unpublishEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  id: string,
  options?: UnpublishOptions,
): Promise<Entry<T>>;
export function unpublishEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  options?: UnpublishOptions,
): Promise<Entry<T>>;
export async function unpublishEntry<T = Record<string, unknown>>(
  remote: Remote,
  collection: string,
  idOrOptions?: string | UnpublishOptions,
  maybeOptions?: UnpublishOptions,
): Promise<Entry<T>> {
  const { id, options } = idAndOptions(idOrOptions, maybeOptions);
  const answer = await call<{ data: Entry<T> }>(remote, restPath(collection, id, "unpublish"), {
    method: "POST",
    body: JSON.stringify(options ?? {}),
  });
  return answer.data;
}

/**
 * Moves an entry (a singleton without `id`) to the trash, restorable for 30 days. Needs
 * content:delete.
 */
export async function deleteEntry(remote: Remote, collection: string, id?: string): Promise<void> {
  // A 204 without a body: `call` answers undefined.
  await call<undefined>(remote, restPath(collection, id), { method: "DELETE" });
}

/** The content methods bound to a remote: `ManagementClient`'s `content`. */
export interface ContentApi {
  /** See getEntry. Needs content:read. */
  get<T = Record<string, unknown>>(
    collection: string,
    id: string,
    options?: ReadOptions,
  ): Promise<Entry<T> | null>;
  get<T = Record<string, unknown>>(
    collection: string,
    options?: ReadOptions,
  ): Promise<Entry<T> | null>;
  /** See listEntries. Needs content:read. */
  list<T = Record<string, unknown>>(
    collection: string,
    options?: ListOptions,
  ): Promise<EntryList<T>>;
  /** See createEntry. Needs content:create. */
  create<T = Record<string, unknown>>(
    collection: string,
    fields: Partial<T>,
    options?: WriteOptions,
  ): Promise<Entry<T>>;
  /** See updateEntry. Needs content:update. */
  update<T = Record<string, unknown>>(
    collection: string,
    id: string,
    fields: Partial<T>,
    options?: WriteOptions,
  ): Promise<Entry<T>>;
  /** See upsertSingleton. Needs content:create or content:update. */
  upsert<T = Record<string, unknown>>(
    collection: string,
    fields: Partial<T>,
    options?: WriteOptions,
  ): Promise<Entry<T>>;
  /** See publishEntry. Needs content:publish. */
  publish<T = Record<string, unknown>>(
    collection: string,
    id: string,
    options?: PublishOptions,
  ): Promise<PublishResult<T>>;
  publish<T = Record<string, unknown>>(
    collection: string,
    options?: PublishOptions,
  ): Promise<PublishResult<T>>;
  /** See unpublishEntry. Needs content:publish. */
  unpublish<T = Record<string, unknown>>(
    collection: string,
    id: string,
    options?: UnpublishOptions,
  ): Promise<Entry<T>>;
  unpublish<T = Record<string, unknown>>(
    collection: string,
    options?: UnpublishOptions,
  ): Promise<Entry<T>>;
  /** See deleteEntry. Needs content:delete. */
  delete(collection: string, id?: string): Promise<void>;
}

/** The content methods bound to `remote`, for `ManagementClient`. */
export function createContentApi(remote: Remote): ContentApi {
  function get<T = Record<string, unknown>>(
    collection: string,
    id: string,
    options?: ReadOptions,
  ): Promise<Entry<T> | null>;
  function get<T = Record<string, unknown>>(
    collection: string,
    options?: ReadOptions,
  ): Promise<Entry<T> | null>;
  function get<T = Record<string, unknown>>(
    collection: string,
    idOrOptions?: string | ReadOptions,
    options?: ReadOptions,
  ) {
    return typeof idOrOptions === "string"
      ? getEntry<T>(remote, collection, idOrOptions, options)
      : getEntry<T>(remote, collection, idOrOptions);
  }
  function publish<T = Record<string, unknown>>(
    collection: string,
    id: string,
    options?: PublishOptions,
  ): Promise<PublishResult<T>>;
  function publish<T = Record<string, unknown>>(
    collection: string,
    options?: PublishOptions,
  ): Promise<PublishResult<T>>;
  function publish<T = Record<string, unknown>>(
    collection: string,
    idOrOptions?: string | PublishOptions,
    options?: PublishOptions,
  ) {
    return typeof idOrOptions === "string"
      ? publishEntry<T>(remote, collection, idOrOptions, options)
      : publishEntry<T>(remote, collection, idOrOptions);
  }
  function unpublish<T = Record<string, unknown>>(
    collection: string,
    id: string,
    options?: UnpublishOptions,
  ): Promise<Entry<T>>;
  function unpublish<T = Record<string, unknown>>(
    collection: string,
    options?: UnpublishOptions,
  ): Promise<Entry<T>>;
  function unpublish<T = Record<string, unknown>>(
    collection: string,
    idOrOptions?: string | UnpublishOptions,
    options?: UnpublishOptions,
  ) {
    return typeof idOrOptions === "string"
      ? unpublishEntry<T>(remote, collection, idOrOptions, options)
      : unpublishEntry<T>(remote, collection, idOrOptions);
  }
  return {
    get,
    list: (collection, options) => listEntries(remote, collection, options),
    create: (collection, fields, options) => createEntry(remote, collection, fields, options),
    update: (collection, id, fields, options) =>
      updateEntry(remote, collection, id, fields, options),
    upsert: (collection, fields, options) => upsertSingleton(remote, collection, fields, options),
    publish,
    unpublish,
    delete: (collection, id) => deleteEntry(remote, collection, id),
  };
}
