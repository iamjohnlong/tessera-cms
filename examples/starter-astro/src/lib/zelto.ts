import { ZELTO_TOKEN, ZELTO_URL } from "astro:env/server";
import { createHttpClient, type TypedDocument, ZeltoError } from "@zelto/client";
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
      const drafts = createHttpClient({ url: ZELTO_URL, token: preview, stega: true });
      return (await drafts.query(document, variables)).data;
    } catch (error) {
      // An expired preview link shows the published site.
      if (!(error instanceof ZeltoError) || error.code !== "UNAUTHENTICATED") throw error;
    }
  }
  const published = createHttpClient({ url: ZELTO_URL, token: ZELTO_TOKEN });
  return (await published.query(document, variables)).data;
}

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];
