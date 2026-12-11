import {
  baseUrl,
  type EngineConnection,
  engineRequest,
  hitOf,
  numberAt,
  type SearchEngine,
  SearchEngineError,
  type SearchQuery,
  stringAt,
} from "./types";

/**
 * Meilisearch (https://www.meilisearch.com/docs/reference/api): writes are tasks, run in order
 * per index; the adapter waits for each to finish so failures are reported, up to a bound.
 */

/** ISO 639-1 → the ISO 639-3 codes Meilisearch's `localizedAttributes` take. */
const MEILI_LOCALES: Record<string, string> = {
  ar: "ara",
  cs: "ces",
  da: "dan",
  de: "deu",
  el: "ell",
  en: "eng",
  es: "spa",
  fi: "fin",
  fr: "fra",
  he: "heb",
  hi: "hin",
  hu: "hun",
  it: "ita",
  ja: "jpn",
  ko: "kor",
  nb: "nob",
  nl: "nld",
  pl: "pol",
  pt: "por",
  ro: "ron",
  ru: "rus",
  sv: "swe",
  th: "tha",
  tr: "tur",
  uk: "ukr",
  vi: "vie",
  zh: "cmn",
};

/** How long a write may stay queued before the adapter stops waiting (it still runs). */
const TASK_WAIT_MS = 15_000;

const quote = (value: string) => `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;

/** A Meilisearch `filter` expression for exact-value filters. */
export function meiliFilter(filters: SearchQuery["filters"]): string | undefined {
  const parts = Object.entries(filters).map(([attribute, value]) =>
    Array.isArray(value)
      ? `${attribute} IN [${value.map(quote).join(", ")}]`
      : `${attribute} = ${quote(value)}`,
  );
  return parts.length > 0 ? parts.join(" AND ") : undefined;
}

export function meilisearch(connection: EngineConnection): SearchEngine {
  const base = baseUrl(connection.url, "Meilisearch");
  const headers = {
    Authorization: `Bearer ${connection.apiKey}`,
    "Content-Type": "application/json",
  };
  const call = (method: string, path: string, body?: unknown, accept?: number[]) =>
    engineRequest(
      connection.outbound,
      `${base}${path}`,
      { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) },
      accept,
    );

  /** Waits for a task; throws its error unless its code is in `ignore`. */
  const settle = async (enqueued: unknown, ignore: readonly string[] = []) => {
    const taskUid = numberAt(enqueued, "taskUid");
    if (taskUid === undefined) return;
    const deadline = Date.now() + TASK_WAIT_MS;
    for (let delay = 25; ; delay = Math.min(delay * 2, 500)) {
      const task = (await call("GET", `/tasks/${taskUid}`)).body;
      const status = stringAt(task, "status");
      if (status === "succeeded") return;
      if (status === "failed" || status === "canceled") {
        const error = typeof task === "object" && task !== null ? Reflect.get(task, "error") : null;
        const code = stringAt(error, "code");
        if (code && ignore.includes(code)) return;
        throw new SearchEngineError(
          `Meilisearch task ${taskUid} ${status}: ${stringAt(error, "message") ?? "no reason given"}`,
        );
      }
      if (Date.now() > deadline) return;
      await new Promise((resolve) => setTimeout(resolve, delay));
    }
  };

  return {
    index(name) {
      const path = `/indexes/${encodeURIComponent(name)}`;
      return {
        async configure(settings) {
          const created = await call("POST", "/indexes", { uid: name, primaryKey: "id" });
          await settle(created.body, ["index_already_exists"]);
          const locale = settings.language ? MEILI_LOCALES[settings.language] : undefined;
          const updated = await call("PATCH", `${path}/settings`, {
            searchableAttributes: settings.searchable,
            filterableAttributes: [...settings.facets, ...settings.sortable],
            sortableAttributes: settings.sortable,
            localizedAttributes: locale
              ? [{ attributePatterns: settings.searchable, locales: [locale] }]
              : null,
          });
          await settle(updated.body);
        },
        async upsert(documents) {
          if (documents.length === 0) return;
          const response = await call("POST", `${path}/documents?primaryKey=id`, documents);
          await settle(response.body);
        },
        async delete(ids) {
          if (ids.length === 0) return;
          const response = await call("POST", `${path}/documents/delete-batch`, ids);
          await settle(response.body, ["index_not_found"]);
        },
        async clear() {
          const response = await call("DELETE", `${path}/documents`);
          await settle(response.body, ["index_not_found"]);
        },
        async search(query) {
          const filter = meiliFilter(query.filters);
          const response = await call("POST", `${path}/search`, {
            q: query.q,
            limit: query.limit,
            offset: query.offset,
            ...(filter ? { filter } : {}),
            ...(query.facets.length > 0 ? { facets: query.facets } : {}),
          });
          const body = response.body;
          const hits = typeof body === "object" && body !== null ? Reflect.get(body, "hits") : [];
          const facets =
            typeof body === "object" && body !== null ? Reflect.get(body, "facetDistribution") : {};
          return {
            hits: Array.isArray(hits) ? hits.map(hitOf) : [],
            total: numberAt(body, "estimatedTotalHits") ?? numberAt(body, "totalHits") ?? 0,
            facets: typeof facets === "object" && facets !== null ? facets : {},
          };
        },
      };
    },
  };
}
