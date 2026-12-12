import { TESSERA_TOKEN, TESSERA_URL } from "astro:env/server";
import { createHttpClient, TesseraError, type TypedDocument } from "@tessera-cms/client";
import type { Locale } from "./site";

/**
 * Runs a typed query (`queries.ts`) over HTTP. `preview` is the visit's preview token
 * (`Astro.locals.preview`): it reads drafts, with stega so the visual editing overlay can link
 * text to its field in the Studio. Without it the site's own token reads published content.
 */
export async function read<TResult, TVariables>(
  document: TypedDocument<TResult, TVariables>,
  variables: TVariables,
  preview: string | null,
): Promise<TResult> {
  if (preview) {
    try {
      const drafts = createHttpClient({ url: TESSERA_URL, token: preview, stega: true });
      return (await drafts.query(document, variables)).data;
    } catch (error) {
      // An expired preview link shows the published site.
      if (!(error instanceof TesseraError) || error.code !== "UNAUTHENTICATED") throw error;
    }
  }
  const published = createHttpClient({ url: TESSERA_URL, token: TESSERA_TOKEN });
  return (await published.query(document, variables)).data;
}

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];
