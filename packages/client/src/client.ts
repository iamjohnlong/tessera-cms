import { ConvexClient, ConvexHttpClient } from "convex/browser";
import { makeFunctionReference } from "convex/server";

/** The `graphql:live` query of a Tessera deployment: one GraphQL request, as JSON text. */
const live = makeFunctionReference<
  "query",
  { token: string; query: string; variables?: string; operationName?: string },
  string
>("graphql:live");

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

export interface TesseraClientOptions {
  /** The deployment URL, e.g. `https://happy-otter-123.convex.cloud`. */
  url: string;
  /** An API token (Settings → API tokens in the Studio). */
  token: string;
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
  });

  return {
    request: async (query, variables) =>
      parseResponse(await http.query(live, args(query, variables))),
    subscribe: (query, variables, onData, onError) => {
      socket ??= new ConvexClient(options.url);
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
    close: async () => {
      await socket?.close();
      socket = undefined;
    },
  };
}
