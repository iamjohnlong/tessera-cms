import { ConvexClient, ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

/** The `graphql:live` query of a Tessera deployment: one GraphQL request, as JSON text. */
const live = makeFunctionReference<
  "query",
  {
    token: string;
    query: string;
    variables?: string;
    operationName?: string;
    stega?: boolean;
  },
  string
>("graphql:live");

/** The `changes:feed` query: one page of the change feed, as JSON text. */
const feed = makeFunctionReference<
  "query",
  { token: string; since?: string; limit?: number },
  string
>("changes:feed");

/**
 * The `usage:countLive` mutation: live reads run as Convex queries, which can't count
 * themselves, so the SDK reports each one for the project's usage dashboard.
 */
const countLive = makeFunctionReference<"mutation", { token: string }, null>("usage:countLive");

export type Variables = Record<string, unknown>;

export interface GraphQLErrorShape {
  message: string;
  path?: (string | number)[];
  extensions?: { code?: string; [key: string]: unknown };
}

/** A request the API answered with errors. `data` holds whatever part of it did resolve. */
export class TesseraError extends Error {
  readonly errors: GraphQLErrorShape[];
  readonly data: unknown;
  constructor(errors: GraphQLErrorShape[], data: unknown) {
    super(errors.map((error) => error.message).join("\n") || "The request failed");
    this.name = "TesseraError";
    this.errors = errors;
    this.data = data;
  }
  /** The first error's `extensions.code`, e.g. UNAUTHENTICATED or QUERY_TOO_BROAD. */
  get code(): string | undefined {
    return this.errors[0]?.extensions?.code;
  }
}

/** Turns a response body into data, or a TesseraError when it carries errors. */
export function parseResponse<TData>(body: string): TData {
  const result: { data?: TData | null; errors?: GraphQLErrorShape[] } = JSON.parse(body);
  if (result.errors && result.errors.length > 0) throw new TesseraError(result.errors, result.data);
  if (result.data === undefined || result.data === null) {
    throw new TesseraError([{ message: "The response has no data" }], null);
  }
  return result.data;
}

/** One change of the environment's content; see docs/CONTENT-API.md#change-feed. */
export interface ContentChange {
  /** Store it, and pass it as `since` to read on after this change. */
  cursor: string;
  type: "entry" | "asset";
  action: "create" | "update" | "publish" | "unpublish" | "delete" | "restore" | "purge";
  /** The entry's or asset's id. */
  id: string;
  /** The entry's model apiId; null for assets. */
  model: string | null;
  stages: string[];
  /** The locales it touched; null when all of them. */
  locales: string[] | null;
  /** ISO 8601. */
  at: string;
  /** The entry's variant it changed (docs/VARIANTS.md); absent for changes to the entry itself. */
  variant?: string;
}

export interface ChangePage {
  data: ContentChange[];
  /** Where to read on from, also past changes the token can't see. */
  cursor: string;
  hasMore: boolean;
}

export interface ChangesOptions {
  /** A cursor from an earlier change; without it, the feed starts at the oldest change kept. */
  since?: string;
  /** Changes per request: 100 by default, at most 500. */
  limit?: number;
  /** Keep waiting for new changes once caught up, until `signal` aborts. */
  follow?: boolean;
  /** How long to wait between requests once caught up, with `follow`: 5 seconds by default. */
  pollIntervalMs?: number;
  signal?: AbortSignal;
}

/**
 * The change feed, change by change, fetching pages with `fetchPage` (the client's `changes()`
 * uses the deployment's `changes:feed` query). Ends once caught up, unless `follow` is set.
 */
export async function* iterateChanges(
  fetchPage: (since: string | undefined, limit: number | undefined) => Promise<ChangePage>,
  options: ChangesOptions = {},
): AsyncGenerator<ContentChange, void, undefined> {
  let since = options.since;
  while (!options.signal?.aborted) {
    const page = await fetchPage(since, options.limit);
    yield* page.data;
    since = page.cursor;
    if (page.hasMore) continue;
    if (!options.follow || options.signal?.aborted) return;
    const signal = options.signal;
    // Promise.withResolvers isn't in the ES2023 lib this package targets.
    await new Promise<void>((resolve) => {
      const timer = setTimeout(resolve, options.pollIntervalMs ?? 5000);
      signal?.addEventListener(
        "abort",
        () => {
          clearTimeout(timer);
          resolve();
        },
        { once: true },
      );
    });
  }
}

/** Turns a `changes:feed` body into a page, or a TesseraError (e.g. CURSOR_EXPIRED). */
export function parseChangePage(body: string): ChangePage {
  const result: Partial<ChangePage> & { error?: { code: string; message: string } } =
    JSON.parse(body);
  if (result.error) {
    throw new TesseraError(
      [{ message: result.error.message, extensions: { code: result.error.code } }],
      null,
    );
  }
  return { data: result.data ?? [], cursor: result.cursor ?? "", hasMore: result.hasMore ?? false };
}

export interface TesseraClientOptions {
  /** The deployment URL, e.g. `https://happy-otter-123.convex.cloud`. */
  url: string;
  /** An API token (Settings → API tokens in the Studio). */
  token: string;
  /**
   * Visual editing (docs/VISUAL-EDITING.md): text fields of draft reads carry stega, so
   * `@tessera-cms/visual-editing` can link them to the Studio. Set it for preview tokens only;
   * published reads are never encoded.
   */
  stega?: boolean;
}

export interface Subscription {
  /** Stops receiving updates. */
  unsubscribe(): void;
}

/**
 * A GraphQL document that carries its types, like the `graphql(…)` and `<Name>Document` exports
 * `tessera typegen` writes (docs/TYPEGEN.md): `__apiType` holds the result and variables types
 * (graphql-codegen's DocumentTypeDecoration, so its documents work too) and `toString()` the text.
 */
export interface TypedDocument<TResult = unknown, TVariables = Variables> {
  readonly __apiType?: (variables: TVariables) => TResult;
  toString(): string;
}

/** The result type of a typed document. */
export type ResultOf<TDocument> =
  TDocument extends TypedDocument<infer TResult, never> ? TResult : never;

/** The variables type of a typed document. */
export type VariablesOf<TDocument> =
  TDocument extends TypedDocument<unknown, infer TVariables> ? TVariables : never;

/** Variables can be left out when the operation has no required ones. */
export type VariablesArgument<TVariables> =
  Record<never, never> extends TVariables ? [variables?: TVariables] : [variables: TVariables];

export interface TesseraClient {
  /** Runs one query and resolves to its `data`; rejects with a TesseraError on errors. */
  request<TData = unknown>(query: string, variables?: Variables): Promise<TData>;
  /** Runs a typed document (`tessera typegen`): its result and variables types are checked. */
  request<TResult, TVariables>(
    document: TypedDocument<TResult, TVariables>,
    ...variables: VariablesArgument<NoInfer<TVariables>>
  ): Promise<TResult>;
  /**
   * Runs a query and calls `onData` with its result now and again whenever the content it reads
   * changes, over a WebSocket. Works in the browser and in long-running servers.
   */
  subscribe<TData = unknown>(
    query: string,
    variables: Variables | undefined,
    onData: (data: TData) => void,
    onError?: (error: TesseraError) => void,
  ): Subscription;
  /** Subscribes to a typed document (`tessera typegen`); `onData` gets its result type. */
  subscribe<TResult, TVariables>(
    document: TypedDocument<TResult, TVariables>,
    // `undefined` only when no variable is required; a union, so generic callers can pass theirs.
    variables: NoInfer<TVariables> | (Record<never, never> extends TVariables ? undefined : never),
    onData: (data: TResult) => void,
    onError?: (error: TesseraError) => void,
  ): Subscription;
  /**
   * The change feed (created, updated, published, unpublished, deleted entries and assets) in
   * commit order, as an async iterator: `for await (const change of client.changes({ since }))`.
   * Store the last `change.cursor` to resume; rejects with CURSOR_EXPIRED past the retention.
   */
  changes(options?: ChangesOptions): AsyncGenerator<ContentChange, void, undefined>;
  /** Closes the WebSocket, if `subscribe` opened one. */
  close(): Promise<void>;
}

export function createClient(options: TesseraClientOptions): TesseraClient {
  const http = new ConvexHttpClient(options.url);
  let socket: ConvexClient | undefined;
  const args = (query: string | TypedDocument<unknown, never>, variables?: unknown) => ({
    token: options.token,
    // A typed document is a String object; Convex takes the text.
    query: String(query),
    ...(variables ? { variables: JSON.stringify(variables) } : {}),
    ...(options.stega ? { stega: true } : {}),
  });

  // Fire and forget: counting never slows or fails a read.
  const report = (client: ConvexClient | ConvexHttpClient) => {
    client.mutation(countLive, { token: options.token }).catch(() => undefined);
  };

  return {
    request: async <TData>(
      query: string | TypedDocument<unknown, never>,
      variables?: unknown,
    ): Promise<TData> => {
      report(http);
      return parseResponse<TData>(await http.query(live, args(query, variables)));
    },
    subscribe: <TData>(
      query: string | TypedDocument<unknown, never>,
      variables: unknown,
      onData: (data: TData) => void,
      onError?: (error: TesseraError) => void,
    ) => {
      socket ??= new ConvexClient(options.url);
      report(socket);
      const unsubscribe = socket.onUpdate(
        live,
        args(query, variables),
        (body) => {
          try {
            onData(parseResponse<TData>(body));
          } catch (error) {
            if (error instanceof TesseraError) onError?.(error);
            else throw error;
          }
        },
        (error) => onError?.(new TesseraError([{ message: error.message }], null)),
      );
      return { unsubscribe };
    },
    changes: (changesOptions) =>
      iterateChanges(
        async (since, limit) =>
          parseChangePage(
            await http.query(feed, {
              token: options.token,
              ...(since === undefined ? {} : { since }),
              ...(limit === undefined ? {} : { limit }),
            }),
          ),
        changesOptions,
      ),
    close: async () => {
      await socket?.close();
      socket = undefined;
    },
  };
}

/**
 * Calls `onChange` whenever a query's result changes after its first answer: the signal for a
 * server-rendered page to fetch itself again (`router.refresh()`, `invalidateAll()`,
 * `refreshNuxtData()`, a reload). Browser only: it opens the client's WebSocket.
 */
export function onContentChange(
  client: Pick<TesseraClient, "subscribe">,
  query: string | TypedDocument<unknown, never>,
  variables: Variables | undefined,
  onChange: () => void,
): Subscription {
  let last: string | undefined;
  return client.subscribe(String(query), variables, (data) => {
    const next = JSON.stringify(data);
    if (last !== undefined && last !== next) onChange();
    last = next;
  });
}

/** How many levels of references and assets a REST read expands: 0 leaves them as ids. */
export type PopulateDepth = 0 | 1 | 2;

/** An entry as the REST API returns it, when its collection's type isn't known. */
export interface RestEntryJson {
  id: string;
  model: string;
  stage: string;
  locale: string;
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  localizations: string[];
  documentInStages: string[];
  fields: Record<string, unknown>;
}

/**
 * The REST API's collections and their entry types at populate depth 0, 1 and 2: the
 * `RestCollections` type `tessera typegen` writes.
 */
export type RestSchema = { [collection: string]: readonly [unknown, unknown, unknown] };

/** Any collection, its entries untyped. */
export type UntypedRestSchema = {
  [collection: string]: [RestEntryJson, RestEntryJson, RestEntryJson];
};

export interface RestReadOptions<D extends PopulateDepth = 0> {
  /** Defaults to the token's default stage. */
  stage?: string;
  /** A locale, or a fallback chain. */
  locale?: string | readonly string[];
  /** Only these fields, by apiId. */
  select?: readonly string[];
  /** Expand references, assets and terms this many levels. */
  populate?: D;
  /** The reader's segments, most specific first (docs/VARIANTS.md). */
  segments?: readonly string[];
}

export interface RestListOptions<D extends PopulateDepth = 0> extends RestReadOptions<D> {
  /** The GraphQL where keys, like `{ title_starts_with: "H" }`. */
  where?: Record<string, unknown>;
  /** Like `publishedOn_DESC`. */
  orderBy?: string;
  /** 25 by default, at most 100. */
  first?: number;
  skip?: number;
}

export interface RestClientOptions {
  /** The deployment's HTTP actions URL, e.g. `https://happy-otter-123.convex.site`. */
  url: string;
  /** An API token; without one, reads see the public models of `project`. */
  token?: string;
  /** Reads without a token: the project's slug, and its environment (the primary one by default). */
  project?: string;
  environment?: string;
}

/** Reads of the REST Content API, typed by `S` (pass typegen's `RestCollections`). */
export interface RestClient<S extends RestSchema = UntypedRestSchema> {
  /** A page of a collection's entries. */
  list<C extends keyof S & string, D extends PopulateDepth = 0>(
    collection: C,
    options?: RestListOptions<D>,
  ): Promise<{ data: S[C][D][]; meta: { first: number; skip: number } }>;
  /** One entry by id, or a singleton (without `id`); null when it isn't in the stage. */
  get<C extends keyof S & string, D extends PopulateDepth = 0>(
    collection: C,
    id?: string,
    options?: RestReadOptions<D>,
  ): Promise<S[C][D] | null>;
}

/** A REST client (docs/CONTENT-API.md#rest-api); errors reject as a TesseraError. */
export function createRestClient<S extends RestSchema = UntypedRestSchema>(
  options: RestClientOptions,
): RestClient<S> {
  /** The body of `GET /rest/v1/<path>`, or null for NOT_FOUND. */
  const read = async <TBody>(
    path: string,
    params: RestListOptions<PopulateDepth>,
  ): Promise<TBody | null> => {
    const url = new URL(`/rest/v1/${path}`, options.url);
    const joined = (value: string | readonly string[] | undefined) =>
      typeof value === "string" ? value : value?.join(",");
    const query: Record<string, string | undefined> = {
      stage: params.stage,
      locale: joined(params.locale),
      select: joined(params.select),
      populate: params.populate === undefined ? undefined : String(params.populate),
      segments: joined(params.segments),
      where: params.where ? JSON.stringify(params.where) : undefined,
      orderBy: params.orderBy,
      first: params.first === undefined ? undefined : String(params.first),
      skip: params.skip === undefined ? undefined : String(params.skip),
      ...(options.token ? {} : { project: options.project, environment: options.environment }),
    };
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, value);
    }
    const response = await fetch(url, {
      headers: options.token ? { Authorization: `Bearer ${options.token}` } : {},
    });
    const body: TBody & { error?: { code: string; message: string; details?: unknown } } =
      await response.json().catch(() => ({}));
    if (response.ok) return body;
    if (response.status === 404 && body.error?.code === "NOT_FOUND") return null;
    throw new TesseraError(
      [
        {
          message: body.error?.message ?? `The request failed (${response.status})`,
          extensions: {
            code: body.error?.code ?? "HTTP_ERROR",
            ...(body.error?.details === undefined ? {} : { details: body.error.details }),
          },
        },
      ],
      null,
    );
  };
  return {
    list: async <C extends keyof S & string, D extends PopulateDepth = 0>(
      collection: C,
      listOptions: RestListOptions<D> = {},
    ) => {
      const body = await read<{ data: S[C][D][]; meta: { first: number; skip: number } }>(
        encodeURIComponent(collection),
        listOptions,
      );
      if (!body) throw new TesseraError([{ message: `No collection "${collection}"` }], null);
      return body;
    },
    get: async <C extends keyof S & string, D extends PopulateDepth = 0>(
      collection: C,
      id?: string,
      readOptions: RestReadOptions<D> = {},
    ) => {
      const path = id
        ? `${encodeURIComponent(collection)}/${encodeURIComponent(id)}`
        : encodeURIComponent(collection);
      return (await read<{ data: S[C][D] }>(path, readOptions))?.data ?? null;
    },
  };
}
