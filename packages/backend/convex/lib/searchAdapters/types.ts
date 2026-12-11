import { type FetchedResponse, type Outbound, RemoteFetchError, safeFetch } from "../remoteFetch";

/**
 * External search engines (SRCH-03, docs/SEARCH.md): one interface over Meilisearch, Typesense
 * and Algolia, spoken with plain `fetch` through the SSRF guard of lib/remoteFetch.ts.
 */

/** A value a search document holds besides its text. */
export type SearchValue = string | number | boolean | string[] | null;

/**
 * One search document: an entry in one stage and locale. `id` is unique across the index;
 * custom attributes are the synced fields by apiId (lib/searchMapping.ts).
 */
export interface SearchDocument {
  id: string;
  entryId: string;
  model: string;
  stage: string;
  locale: string;
  title: string | null;
  slug: string | null;
  url: string | null;
  /** The searchable text of the synced text fields, joined. */
  text: string;
  /** Unix seconds. */
  updatedAt: number;
  publishedAt: number | null;
  [attribute: string]: SearchValue;
}

/** How an attribute is stored: what Typesense needs declared up front. */
export type AttributeType = "string" | "string[]" | "int" | "float" | "boolean";

/** What an index needs to know about the documents it holds. */
export interface IndexSettings {
  /** Attributes matched by the query, in order of importance. */
  searchable: string[];
  /** Attributes with exact-value filters and facet counts. */
  facets: string[];
  /** Numeric attributes for range filters and sorting. */
  sortable: string[];
  /** Every attribute besides `id`, with its type. */
  types: Record<string, AttributeType>;
  /** The index's language (ISO 639-1, e.g. `ja`) when it holds one locale; tunes tokenizing. */
  language: string | null;
}

export interface SearchQuery {
  q: string;
  /** Exact-value filters, AND-ed; a list matches any of its values. */
  filters: Record<string, string | string[]>;
  /** Facet attributes to count. */
  facets: string[];
  limit: number;
  offset: number;
}

export interface SearchResult {
  hits: Record<string, unknown>[];
  total: number;
  /** Counts by facet attribute, then by value. */
  facets: Record<string, Record<string, number>>;
}

/** One index of an engine. */
export interface SearchIndex {
  /** Creates the index if needed and applies `settings`. */
  configure(settings: IndexSettings): Promise<void>;
  /** Adds or replaces documents by id. */
  upsert(documents: SearchDocument[]): Promise<void>;
  /** Removes documents by id; ids it doesn't hold are ignored. */
  delete(ids: string[]): Promise<void>;
  /** Removes every document, keeping the settings. */
  clear(): Promise<void>;
  search(query: SearchQuery): Promise<SearchResult>;
}

export interface SearchEngine {
  index(name: string): SearchIndex;
}

/** Where an engine is and the key to use. */
export interface EngineConnection {
  /** Base URL: Meilisearch and Typesense; for Algolia an optional host override. */
  url?: string | undefined;
  /** Algolia's application id. */
  appId?: string | undefined;
  apiKey: string;
  /** What makes the guarded requests: the calling action's ctx (lib/remoteFetch.ts). */
  outbound: Outbound;
}

/** An engine answered with an error, or couldn't be reached. */
export class SearchEngineError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

const TIMEOUT_MS = 20_000;
/** Search responses and task polls stay small; facet-heavy results can grow. */
const MAX_RESPONSE_BYTES = 5_000_000;

export interface EngineResponse {
  status: number;
  body: unknown;
}

/**
 * One request to an engine through the SSRF guard. Answers outside 2xx throw unless their
 * status is in `accept` (e.g. 404 for "no such index").
 */
export async function engineRequest(
  outbound: Outbound,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  accept: readonly number[] = [],
): Promise<EngineResponse> {
  let response: FetchedResponse;
  try {
    response = await safeFetch(outbound, url, init, {
      timeoutMs: TIMEOUT_MS,
      maxBytes: MAX_RESPONSE_BYTES,
    });
  } catch (error) {
    if (error instanceof RemoteFetchError) throw new SearchEngineError(error.message);
    throw error;
  }
  let body: unknown = response.text;
  try {
    body = response.text ? JSON.parse(response.text) : null;
  } catch {
    // Typesense's import answers JSON lines; callers parse those themselves.
  }
  if ((response.status < 200 || response.status >= 300) && !accept.includes(response.status)) {
    const detail =
      typeof body === "object" && body !== null && "message" in body
        ? String(body.message)
        : response.text.slice(0, 300);
    throw new SearchEngineError(
      `${init.method} ${new URL(url).pathname} answered ${response.status}: ${detail}`,
      response.status,
    );
  }
  return { status: response.status, body };
}

/** The base URL without a trailing slash; throws when it isn't http(s). */
export function baseUrl(url: string | undefined, engine: string): string {
  if (!url) throw new SearchEngineError(`${engine} needs a URL`);
  return url.replace(/\/+$/, "");
}

/** A record's string field, or undefined. */
export function stringAt(value: unknown, key: string): string | undefined {
  const found: unknown =
    typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
  return typeof found === "string" ? found : undefined;
}

/** A record's number field, or undefined. */
export function numberAt(value: unknown, key: string): number | undefined {
  const found: unknown =
    typeof value === "object" && value !== null ? Reflect.get(value, key) : undefined;
  return typeof found === "number" ? found : undefined;
}

/** Drops the bulky `text` from a hit; frontends show titles and link to the entry. */
export function hitOf(document: Record<string, unknown>): Record<string, unknown> {
  const { text: _text, objectID: _objectID, _highlightResult, _rankingInfo, ...rest } = document;
  return rest;
}
