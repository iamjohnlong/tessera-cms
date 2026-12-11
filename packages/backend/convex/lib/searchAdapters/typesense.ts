import {
  type AttributeType,
  baseUrl,
  type EngineConnection,
  engineRequest,
  hitOf,
  type IndexSettings,
  numberAt,
  type SearchEngine,
  SearchEngineError,
  type SearchQuery,
  stringAt,
} from "./types";

/**
 * Typesense (https://typesense.org/docs/latest/api/): a collection per index, with its fields
 * declared up front; changed fields are dropped and added again.
 */

const TYPESENSE_TYPES: Record<AttributeType, string> = {
  string: "string",
  "string[]": "string[]",
  int: "int64",
  float: "float",
  boolean: "bool",
};

/** Attributes every document has; the others are optional. */
const REQUIRED = ["entryId", "model", "stage", "locale", "updatedAt", "text"];

export interface TypesenseField {
  name: string;
  type: string;
  facet?: boolean;
  optional?: boolean;
  index?: boolean;
  sort?: boolean;
  locale?: string;
}

/** The collection's fields for `settings` (`id` is implicit). */
export function typesenseFields(settings: IndexSettings): TypesenseField[] {
  const facets = new Set(settings.facets);
  const sortable = new Set(settings.sortable);
  const searchable = new Set(settings.searchable);
  return Object.entries(settings.types).map(([name, type]) => {
    const indexed = facets.has(name) || sortable.has(name) || searchable.has(name);
    return {
      name,
      type: TYPESENSE_TYPES[type],
      ...(facets.has(name) ? { facet: true } : {}),
      ...(REQUIRED.includes(name) ? {} : { optional: true }),
      ...(indexed ? {} : { index: false }),
      ...(sortable.has(name) ? { sort: true } : {}),
      ...(searchable.has(name) && settings.language ? { locale: settings.language } : {}),
    };
  });
}

const backtick = (value: string) => `\`${value.replace(/`/g, "")}\``;

/** A Typesense `filter_by` expression for exact-value filters. */
export function typesenseFilter(filters: SearchQuery["filters"]): string | undefined {
  const parts = Object.entries(filters).map(([attribute, value]) =>
    Array.isArray(value)
      ? `${attribute}:=[${value.map(backtick).join(",")}]`
      : `${attribute}:=${backtick(value)}`,
  );
  return parts.length > 0 ? parts.join(" && ") : undefined;
}

export function typesense(connection: EngineConnection): SearchEngine {
  const base = baseUrl(connection.url, "Typesense");
  const headers = { "X-TYPESENSE-API-KEY": connection.apiKey, "Content-Type": "application/json" };
  const call = (method: string, path: string, body?: string, accept?: number[]) =>
    engineRequest(
      connection.outbound,
      `${base}${path}`,
      { method, headers, ...(body === undefined ? {} : { body }) },
      accept,
    );

  return {
    index(name) {
      const path = `/collections/${encodeURIComponent(name)}`;
      return {
        async configure(settings) {
          const fields = typesenseFields(settings);
          const existing = await call("GET", path, undefined, [404]);
          if (existing.status === 404) {
            await call(
              "POST",
              "/collections",
              JSON.stringify({ name, fields, default_sorting_field: "updatedAt" }),
            );
            return;
          }
          const current = new Map<string, TypesenseField>();
          const declared =
            typeof existing.body === "object" && existing.body !== null
              ? Reflect.get(existing.body, "fields")
              : [];
          for (const field of Array.isArray(declared) ? declared : []) {
            const fieldName = stringAt(field, "name");
            if (fieldName) current.set(fieldName, field);
          }
          const changes: Record<string, unknown>[] = [];
          for (const field of fields) {
            const before = current.get(field.name);
            const same =
              before &&
              before.type === field.type &&
              Boolean(before.facet) === Boolean(field.facet) &&
              Boolean(before.optional) === Boolean(field.optional) &&
              (before.index ?? true) === (field.index ?? true) &&
              (before.locale || "") === (field.locale ?? "");
            if (same) continue;
            if (before) changes.push({ name: field.name, drop: true });
            changes.push({ ...field });
          }
          if (changes.length > 0) await call("PATCH", path, JSON.stringify({ fields: changes }));
        },
        async upsert(documents) {
          if (documents.length === 0) return;
          // Typesense takes a missing optional field, not a null one.
          const lines = documents
            .map((document) =>
              JSON.stringify(
                Object.fromEntries(Object.entries(document).filter(([, value]) => value !== null)),
              ),
            )
            .join("\n");
          const response = await call("POST", `${path}/documents/import?action=upsert`, lines);
          const answers =
            typeof response.body === "string"
              ? response.body.split("\n").filter(Boolean)
              : [JSON.stringify(response.body)];
          const failed = answers
            .map((line) => JSON.parse(line) as unknown)
            .filter((answer) => Reflect.get(Object(answer), "success") !== true);
          if (failed.length > 0) {
            throw new SearchEngineError(
              `Typesense refused ${failed.length} of ${documents.length} documents: ${stringAt(failed[0], "error") ?? "no reason given"}`,
            );
          }
        },
        async delete(ids) {
          if (ids.length === 0) return;
          const filter = encodeURIComponent(`id:[${ids.map(backtick).join(",")}]`);
          await call("DELETE", `${path}/documents?filter_by=${filter}`, undefined, [404]);
        },
        async clear() {
          await call("DELETE", `${path}/documents?truncate=true`, undefined, [404]);
        },
        async search(query) {
          const filter = typesenseFilter(query.filters);
          const params = new URLSearchParams({
            q: query.q || "*",
            query_by: "title,slug,text",
            per_page: String(query.limit),
            // Typesense pages from 1; offsets that aren't a page multiple round down.
            page: String(Math.floor(query.offset / query.limit) + 1),
            ...(filter ? { filter_by: filter } : {}),
            ...(query.facets.length > 0 ? { facet_by: query.facets.join(",") } : {}),
          });
          const response = await call("GET", `${path}/documents/search?${params}`);
          const body = Object(response.body);
          const hits: unknown = Reflect.get(body, "hits");
          const counts: unknown = Reflect.get(body, "facet_counts");
          const facets: Record<string, Record<string, number>> = {};
          for (const facet of Array.isArray(counts) ? counts : []) {
            const field = stringAt(facet, "field_name");
            const values: unknown = Reflect.get(Object(facet), "counts");
            if (!field || !Array.isArray(values)) continue;
            facets[field] = Object.fromEntries(
              values.map((entry) => [
                stringAt(entry, "value") ?? "",
                numberAt(entry, "count") ?? 0,
              ]),
            );
          }
          return {
            hits: Array.isArray(hits)
              ? hits.map((hit) => hitOf(Object(Reflect.get(Object(hit), "document"))))
              : [],
            total: numberAt(body, "found") ?? 0,
            facets,
          };
        },
      };
    },
  };
}
