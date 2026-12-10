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

const DEFAULT_RETRIES = 3;
const DEFAULT_MAX_WAIT_MS = 60_000;

/**
 * How long a 429 asks to wait, in milliseconds: its `Retry-After` in seconds or as an HTTP
 * date; without one, 1, 2, 4… seconds by attempt.
 */
function retryDelay(response: Response, attempt: number): number {
  const header = response.headers.get("Retry-After")?.trim();
  if (header) {
    if (/^\d+$/.test(header)) return Number(header) * 1000;
    const date = Date.parse(header);
    if (!Number.isNaN(date)) return Math.max(0, date - Date.now());
  }
  return 1000 * 2 ** attempt;
}

/**
 * Sends one request as the token. A 429 is retried after the wait its `Retry-After` asks for,
 * whatever the method: Tessera answers 429 only from its rate limiters, which run before the
 * route does anything (lib/rateLimits.ts), so a refused POST changed nothing and is safe to send
 * again. Bodies are strings here, so they can be sent again.
 */
export async function send(remote: Remote, path: string, init: RequestInit): Promise<Response> {
  const fetchImpl = remote.fetch ?? fetch;
  const url = new URL(path, remote.url);
  const retries = remote.retry === false ? 0 : (remote.retry?.retries ?? DEFAULT_RETRIES);
  const maxWaitMs = remote.retry === false ? 0 : (remote.retry?.maxWaitMs ?? DEFAULT_MAX_WAIT_MS);
  for (let attempt = 0; ; attempt++) {
    const response = await fetchImpl(url, init);
    if (response.status !== 429 || attempt >= retries) return response;
    const wait = retryDelay(response, attempt);
    if (wait > maxWaitMs) return response;
    // The refused answer isn't read; free it before waiting.
    await response.body?.cancel();
    // The packages target ES2023, whose lib has no Promise.withResolvers.
    await new Promise((resolve) => setTimeout(resolve, wait));
  }
}

/** An error the management API answered with: its HTTP status, code, message and details. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

/** The `{ error: { code, message, details? } }` answer of a refused call, as an ApiError. */
function errorOf(status: number, body: unknown, text: string): ApiError {
  const error =
    typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
  if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
    return new ApiError(
      status,
      String(error.code),
      String(error.message),
      "details" in error ? error.details : undefined,
    );
  }
  return new ApiError(status, "HTTP_ERROR", `${status} ${text.slice(0, 200)}`);
}

/**
 * Calls a management API path as the token and returns its JSON answer as `T`; answers that
 * aren't 2xx throw an ApiError.
 */
export async function call<T>(remote: Remote, path: string, init: RequestInit = {}): Promise<T> {
  const response = await send(remote, path, {
    ...init,
    headers: {
      Authorization: `Bearer ${remote.token}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!response.ok) throw errorOf(response.status, body, text);
  // The server's documented answer for this path (docs/MANAGEMENT-API.md); not re-validated.
  const value = body as T;
  return value;
}

/** POSTs `body` as JSON to `/management/v1/<path>`. */
export const post = <T>(remote: Remote, path: string, body: unknown) =>
  call<T>(remote, `/management/v1/${path}`, { method: "POST", body: JSON.stringify(body) });

/** GETs a text document (an SDL) as the token. */
export async function fetchText(remote: Remote, path: string): Promise<string> {
  const response = await send(remote, path, {
    headers: { Authorization: `Bearer ${remote.token}` },
  });
  const text = await response.text();
  if (!response.ok) {
    let body: unknown;
    try {
      body = JSON.parse(text);
    } catch {
      body = undefined;
    }
    throw errorOf(response.status, body, text);
  }
  return text;
}
