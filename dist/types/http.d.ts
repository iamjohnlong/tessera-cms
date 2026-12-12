/** Where the client talks to: the deployment's HTTP actions URL and an API token. */
export interface Remote {
    /** The deployment's HTTP actions URL, e.g. `https://happy-otter-123.convex.site`. */
    url: string;
    /** An API token (`tsr_…`); its permissions decide what each call may do. */
    token: string;
    /** The `fetch` to use; the global one by default (Node 18+, browsers, Deno, Bun, workers). */
    fetch?: typeof fetch;
    /** Retrying rate-limited (429) calls; on by default, `false` turns it off. See `send`. */
    retry?: RetryOptions | false;
}
export interface RetryOptions {
    /** How many times to retry one call after a 429 (default 3). */
    retries?: number;
    /**
     * The longest wait before a retry, in milliseconds (default 60 000). A 429 asking for a
     * longer wait is thrown at once, as an ApiError with code RATE_LIMITED.
     */
    maxWaitMs?: number;
}
/**
 * Sends one request as the token. A 429 is retried after the wait its `Retry-After` asks for,
 * whatever the method: Tessera answers 429 only from its rate limiters, which run before the
 * route does anything (lib/rateLimits.ts), so a refused POST changed nothing and is safe to send
 * again. Bodies are strings here, so they can be sent again.
 */
export declare function send(remote: Remote, path: string, init: RequestInit): Promise<Response>;
/** An error the management API answered with: its HTTP status, code, message and details. */
export declare class ApiError extends Error {
    readonly status: number;
    readonly code: string;
    readonly details?: unknown;
    constructor(status: number, code: string, message: string, details?: unknown);
}
/**
 * Calls a management API path as the token and returns its JSON answer as `T`; answers that
 * aren't 2xx throw an ApiError.
 */
export declare function call<T>(remote: Remote, path: string, init?: RequestInit): Promise<T>;
/** POSTs `body` as JSON to `/management/v1/<path>`. */
export declare const post: <T>(remote: Remote, path: string, body: unknown) => Promise<T>;
/** GETs a text document (an SDL) as the token. */
export declare function fetchText(remote: Remote, path: string): Promise<string>;
