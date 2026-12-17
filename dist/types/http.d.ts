import { type TypedDocument, type VariablesArgument } from "./client.js";
/**
 * The GraphQL Content API over plain HTTP (docs/CONTENT-API.md): one `fetch` per query, sent as
 * a `GET` so it's cacheable, and answered with the surrogate keys of the content it read
 * (docs/CACHING.md). Mutations go as a `POST`, which the API requires and no cache keeps.
 * It suits server rendering in any framework: no WebSocket, and the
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
    /**
     * Runs one query or mutation and resolves to its `data`; rejects with a TesseraError on
     * errors. A document with a mutation operation is sent as a POST.
     */
    request<TResult, TVariables>(document: TypedDocument<TResult, TVariables>, ...variables: VariablesArgument<NoInfer<TVariables>>): Promise<TResult>;
    request<TData = unknown>(query: string, variables?: Record<string, unknown>): Promise<TData>;
    /** Like `request`, with the response's cache tags and freshness, and per-request options. */
    query<TResult, TVariables>(document: TypedDocument<TResult, TVariables>, variables: NoInfer<TVariables> | (Record<never, never> extends TVariables ? undefined : never), options?: HttpRequestOptions): Promise<HttpResult<TResult>>;
    query<TData = unknown>(query: string, variables?: Record<string, unknown>, options?: HttpRequestOptions): Promise<HttpResult<TData>>;
}
/** A response's (or its headers') surrogate keys: `Surrogate-Key`, else `Cache-Tag`. */
export declare function cacheTagsOf(response: {
    headers: {
        get(name: string): string | null;
    };
}): string[];
export declare function createHttpClient(options: HttpClientOptions): HttpClient;
