import { createHttpClient, TesseraError, type TypedDocument } from "@tessera-cms/client";
import { TESSERA_TOKEN, TESSERA_URL } from "$app/env/private";
import type { Locale } from "./site";

/** The deployment's HTTP actions URL; `/preview` checks tokens against it. */
export function tesseraUrl(): string {
  if (!TESSERA_URL) throw new Error("Set TESSERA_URL in examples/starter-sveltekit/.env.local");
  return TESSERA_URL;
}

/**
 * Runs a typed query (`queries.ts`) over HTTP, from a server `load`. `preview` is the visit's
 * preview token (`locals.preview`): it reads drafts, with stega so the visual editing overlay
 * can link text to its field in the Studio. Without it the site's own token reads published
 * content. `fetch` is the load's, so SvelteKit tracks the request.
 */
export async function read<TResult, TVariables>(
  event: { fetch: typeof fetch; locals: App.Locals },
  document: TypedDocument<TResult, TVariables>,
  variables: TVariables,
): Promise<TResult> {
  const url = tesseraUrl();
  const { preview } = event.locals;
  if (preview) {
    try {
      const drafts = createHttpClient({ url, token: preview, stega: true, fetch: event.fetch });
      return (await drafts.query(document, variables)).data;
    } catch (error) {
      // An expired preview link shows the published site.
      if (!(error instanceof TesseraError) || error.code !== "UNAUTHENTICATED") throw error;
    }
  }
  if (!TESSERA_TOKEN) throw new Error("Set TESSERA_TOKEN in examples/starter-sveltekit/.env.local");
  const published = createHttpClient({ url, token: TESSERA_TOKEN, fetch: event.fetch });
  return (await published.query(document, variables)).data;
}

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];
