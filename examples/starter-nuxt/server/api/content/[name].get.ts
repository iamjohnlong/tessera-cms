import { QUERIES, type QueryName } from "#shared/queries";
import { PREVIEW_COOKIE } from "#shared/site";

/**
 * The site's content endpoint: `/api/content/<name>?variables=<json>` runs one of the site's
 * own queries (`shared/queries.ts`) with the server's API token, so the token never reaches the
 * browser. In preview mode (the cookie `/preview` sets) it reads drafts with the preview token.
 * Pages call it through `useContent`.
 */
export default defineEventHandler(async (event) => {
  const name = getRouterParam(event, "name") ?? "";
  if (!Object.hasOwn(QUERIES, name)) throw createError({ statusCode: 404 });
  const document = QUERIES[name as QueryName];
  let variables: object;
  try {
    variables = JSON.parse(String(getQuery(event).variables ?? "{}"));
  } catch {
    throw createError({ statusCode: 400, statusMessage: "variables must be JSON" });
  }
  // The query checks the variables' types; the result is typed where it's used (`useContent`).
  return await readContent<unknown, object>(
    String(document),
    variables,
    getCookie(event, PREVIEW_COOKIE) ?? null,
  );
});
