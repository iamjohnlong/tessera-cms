import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";
import { SEARCH_KEY_PURPOSE } from "./externalSearch";
import type { PublicTarget } from "./publicAccess";
import { SearchEngineError, searchEngine } from "./searchAdapters";
import { openSecret } from "./secrets";

/**
 * `GET /rest/v1/search` (docs/SEARCH.md, "Search proxy"): one URL for frontends, answered by
 * the environment's search engine with its search-only key. Parameters: `q`, `model`, `stage`
 * (PUBLISHED), `locale` (the default locale), `limit` (1–100, 20), `offset`, `facets` (comma
 * separated) and `filter.<attribute>=<value>` (repeat for any of several values). The answer is
 * `{ data: { hits, total, facets } }`, the same for every engine.
 */

const MAX_QUERY_LENGTH = 512;
const MAX_OFFSET = 10_000;

export async function searchProxy(
  ctx: ActionCtx,
  params: URLSearchParams,
  caller: { token: string } | { target: PublicTarget },
): Promise<{ status: number; body: string }> {
  const error = (status: number, code: string, message: string) => ({
    status,
    body: JSON.stringify({ error: { code, message } }),
  });
  const q = params.get("q") ?? "";
  if (q.length > MAX_QUERY_LENGTH) {
    return error(400, "BAD_REQUEST", `q is limited to ${MAX_QUERY_LENGTH} characters`);
  }
  const limit = Number(params.get("limit") ?? "20");
  const offset = Number(params.get("offset") ?? "0");
  if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
    return error(400, "BAD_REQUEST", "limit must be a whole number from 1 to 100");
  }
  if (!Number.isInteger(offset) || offset < 0 || offset > MAX_OFFSET) {
    return error(400, "BAD_REQUEST", `offset must be a whole number from 0 to ${MAX_OFFSET}`);
  }
  const model = params.get("model");
  const stage = params.get("stage");
  const locale = params.get("locale");
  const target = await ctx.runQuery(internal.externalSearch.proxyTarget, {
    ...caller,
    ...(model ? { model } : {}),
    ...(stage ? { stage } : {}),
    ...(locale ? { locale } : {}),
  });
  if ("error" in target) return error(target.error.status, target.error.code, target.error.message);

  const facets = (params.get("facets") ?? "")
    .split(",")
    .map((facet) => facet.trim())
    .filter(Boolean);
  const unknownFacet = facets.find((facet) => !target.facets.includes(facet));
  if (unknownFacet) {
    return error(
      400,
      "BAD_REQUEST",
      `${unknownFacet} isn't a facet: use ${target.facets.join(", ")}`,
    );
  }
  const filters: Record<string, string[]> = {};
  for (const [key, value] of params) {
    if (!key.startsWith("filter.")) continue;
    const attribute = key.slice("filter.".length);
    if (!target.facets.includes(attribute) || attribute in target.filters) {
      return error(400, "BAD_REQUEST", `Can't filter on ${attribute}`);
    }
    filters[attribute] = [...(filters[attribute] ?? []), value];
  }

  const { connection } = target;
  try {
    const engine = searchEngine(connection.provider, {
      url: connection.url,
      appId: connection.appId,
      apiKey: await openSecret(connection.apiKey, SEARCH_KEY_PURPOSE),
      outbound: ctx,
    });
    const result = await engine.index(target.index).search({
      q,
      filters: { ...filters, ...target.filters },
      facets,
      limit,
      offset,
    });
    return { status: 200, body: JSON.stringify({ data: result }) };
  } catch (cause) {
    if (cause instanceof SearchEngineError) {
      return error(502, "SEARCH_ENGINE_ERROR", cause.message);
    }
    throw cause;
  }
}
