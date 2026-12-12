import { createHttpClient, TesseraError, type TypedDocument } from "@tessera-cms/client";
import { cacheLife, cacheTag } from "next/cache";
import { cookies, draftMode } from "next/headers";
import { connection } from "next/server";
import { type Locale, PREVIEW_COOKIE } from "./site";

function env(name: "TESSERA_URL" | "TESSERA_TOKEN"): string {
  const value = process.env[name];
  if (!value) throw new Error(`Set ${name} in examples/starter-next/.env.local`);
  return value;
}

/**
 * A published read, kept in Next's cache under the surrogate keys of the content it read
 * (`entry:<id>`, `m:<modelId>`, docs/CACHING.md). The Tessera webhook names the same keys in
 * `cacheTags`, and `/api/revalidate` drops exactly those. Without the webhook, a copy is
 * refreshed after an hour (`cacheLife`).
 */
async function cachedRead(query: string, variables: object): Promise<unknown> {
  "use cache";
  cacheLife("hours");
  const client = createHttpClient({ url: env("TESSERA_URL"), token: env("TESSERA_TOKEN") });
  const result = await client.query(query, { ...variables });
  // `cacheTag` takes 128 tags; the project's, environment's and models' keys come first.
  cacheTag(...result.cacheTags.slice(0, 128));
  return result.data;
}

/** The preview token of this visit: set by `/api/draft` together with Next's draft mode. */
export async function previewToken(): Promise<string | null> {
  const { isEnabled } = await draftMode();
  return isEnabled ? ((await cookies()).get(PREVIEW_COOKIE)?.value ?? null) : null;
}

/**
 * Runs a typed query (`queries.ts`). Published content comes from the cache; in draft mode the
 * visit's preview token reads drafts instead, uncached, with stega so the visual editing
 * overlay can link text to its field in the Studio.
 */
export async function read<TResult, TVariables extends object>(
  document: TypedDocument<TResult, TVariables>,
  variables: TVariables,
): Promise<TResult> {
  // Rendered per request, so `next build` doesn't need to reach Tessera. Remove this line to
  // prerender pages at build time once it can.
  await connection();
  const preview = await previewToken();
  if (preview) {
    const client = createHttpClient({
      url: env("TESSERA_URL"),
      token: preview,
      stega: true,
      fetchOptions: { cache: "no-store" },
    });
    try {
      return (await client.query(document, variables)).data;
    } catch (error) {
      // An expired preview link shows the published site.
      if (!(error instanceof TesseraError) || error.code !== "UNAUTHENTICATED") throw error;
    }
  }
  // The document's types describe what the query returns.
  return (await cachedRead(String(document), variables)) as TResult;
}

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];
