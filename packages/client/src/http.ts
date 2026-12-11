import { parseResponse, TesseraError, type TypedDocument, type VariablesArgument } from "./client";

/**
 * The GraphQL Content API over plain HTTP (docs/CONTENT-API.md): one `fetch` per query, sent as
 * a `GET` so it's cacheable, and answered with the surrogate keys of the content it read
 * (docs/CACHING.md). It suits server rendering in any framework: no WebSocket, and the
 * framework's own `fetch` options pass straight through (`fetchOptions`), so a data cache can
 * tag what it keeps with `cacheTags` and drop it when a webhook's `cacheTags` name a key.
 */

/** `fetch` options, with whatever a framework adds to them (Next.js: `next: { revalidate }`). */
export type FetchOptions = RequestInit & Record<string, unknown>;

export interface HttpClientOptions {
  /** The deployment's HTTP actions URL, e.g. `https://happy-otter-123.convex.site`. */
  url: string;
  /** An API token; without one, reads see the public models of `project`. */
  token?: string;
  /** Reads without a token: the project's slug, and its environment (the primary one by default). */
  project?: string;
  environment?: string;
  /** Visual editing: draft reads carry stega (docs/VISUAL-EDITING.md). Preview tokens only. */
  stega?: boolean;
  /** Options for every request's `fetch`; a request's own are merged over them. */
  fetchOptions?: FetchOptions;
  /** The `fetch` to use: the global one by default. */
  fetch?: typeof fetch;
}

export interface HttpRequestOptions {
  /** Options for this request's `fetch`, over the client's. */
  fetchOptions?: FetchOptions;
}

/** A query's data, with how the response may be cached. */
export interface HttpResult<TData> {
  data: TData;
  /**
   * The surrogate keys of the content the query read (`entry:<id>`, `m:<modelId>`, …): tag a
   * cached copy with them. Empty for reads that are never cached (drafts, stega).
   */
  cacheTags: string[];
  /**
   * How many seconds a shared cache may keep the response (`s-maxage`); null when it's private
   * to the reader, or not to be stored at all.
   */
  maxAge: number | null;
  etag: string | null;
}

export interface HttpClient {
  /** Runs one query and resolves to its `data`; rejects with a TesseraError on errors. */
  request<TResult, TVariables>(
    document: TypedDocument<TResult, TVariables>,
    ...variables: VariablesArgument<NoInfer<TVariables>>
  ): Promise<TResult>;
  request<TData = unknown>(query: string, variables?: Record<string, unknown>): Promise<TData>;
  /** Like `request`, with the response's cache tags and freshness, and per-request options. */
  query<TResult, TVariables>(
    document: TypedDocument<TResult, TVariables>,
    // `undefined` only when no variable is required.
    variables: NoInfer<TVariables> | (Record<never, never> extends TVariables ? undefined : never),
    options?: HttpRequestOptions,
  ): Promise<HttpResult<TResult>>;
  query<TData = unknown>(
    query: string,
    variables?: Record<string, unknown>,
    options?: HttpRequestOptions,
  ): Promise<HttpResult<TData>>;
}

/** A response's (or its headers') surrogate keys: `Surrogate-Key`, else `Cache-Tag`. */
export function cacheTagsOf(response: { headers: { get(name: string): string | null } }): string[] {
  const keys = response.headers.get("Surrogate-Key");
  const list = keys ? keys.split(" ") : (response.headers.get("Cache-Tag") ?? "").split(",");
  return list.map((tag) => tag.trim()).filter(Boolean);
}

/** A URL longer than this is sent as a POST instead, which is never cacheable. */
const MAX_GET_URL_LENGTH = 6000;

export function createHttpClient(options: HttpClientOptions): HttpClient {
  const send = options.fetch ?? fetch;
  const query = async <TData>(
    document: string | TypedDocument<unknown, never>,
    variables?: unknown,
    requestOptions?: HttpRequestOptions,
  ): Promise<HttpResult<TData>> => {
    const url = new URL("/graphql", options.url);
    const text = String(document);
    url.searchParams.set("query", text);
    if (variables) url.searchParams.set("variables", JSON.stringify(variables));
    const fetchOptions = { ...options.fetchOptions, ...requestOptions?.fetchOptions };
    const headers = new Headers(fetchOptions.headers);
    if (options.token) headers.set("Authorization", `Bearer ${options.token}`);
    else if (options.project) {
      headers.set("X-Tessera-Project", options.project);
      if (options.environment) headers.set("X-Tessera-Environment", options.environment);
    }
    if (options.stega) headers.set("X-Tessera-Stega", "1");
    const get = url.href.length <= MAX_GET_URL_LENGTH;
    if (!get) headers.set("Content-Type", "application/json");
    const response = await send(get ? url : new URL("/graphql", options.url), {
      ...fetchOptions,
      headers,
      ...(get
        ? { method: "GET" }
        : { method: "POST", body: JSON.stringify({ query: text, variables: variables ?? null }) }),
    });
    const body = await response.text();
    let data: TData;
    try {
      data = parseResponse<TData>(body);
    } catch (error) {
      if (error instanceof TesseraError) throw error;
      // Not a GraphQL body: a proxy's error page, or the wrong URL.
      throw new TesseraError(
        [
          {
            message: `The request failed (${response.status})`,
            extensions: { code: "HTTP_ERROR" },
          },
        ],
        null,
      );
    }
    const control = response.headers.get("Cache-Control") ?? "";
    const sMaxAge = /(?:^|,)\s*s-maxage=(\d+)/.exec(control)?.[1];
    return {
      data,
      cacheTags: cacheTagsOf(response),
      maxAge: /\bpublic\b/.test(control) && sMaxAge !== undefined ? Number(sMaxAge) : null,
      etag: response.headers.get("ETag"),
    };
  };
  return {
    request: async <TData>(document: string | TypedDocument<unknown, never>, variables?: unknown) =>
      (await query<TData>(document, variables)).data,
    query,
  };
}
