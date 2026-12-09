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
   * `@tessera/visual-editing` can link them to the Studio. Set it for preview tokens only;
   * published reads are never encoded.
   */
  stega?: boolean;
}

export interface Subscription {
  /** Stops receiving updates. */
  unsubscribe(): void;
}

export interface TesseraClient {
  /** Runs one query and resolves to its `data`; rejects with a TesseraError on errors. */
  request<TData = unknown>(query: string, variables?: Variables): Promise<TData>;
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
  const args = (query: string, variables?: Variables) => ({
    token: options.token,
    query,
    ...(variables ? { variables: JSON.stringify(variables) } : {}),
    ...(options.stega ? { stega: true } : {}),
  });

  // Fire and forget: counting never slows or fails a read.
  const report = (client: ConvexClient | ConvexHttpClient) => {
    client.mutation(countLive, { token: options.token }).catch(() => undefined);
  };

  return {
    request: async (query, variables) => {
      report(http);
      return parseResponse(await http.query(live, args(query, variables)));
    },
    subscribe: (query, variables, onData, onError) => {
      socket ??= new ConvexClient(options.url);
      report(socket);
      const unsubscribe = socket.onUpdate(
        live,
        args(query, variables),
        (body) => {
          try {
            onData(parseResponse(body));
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
