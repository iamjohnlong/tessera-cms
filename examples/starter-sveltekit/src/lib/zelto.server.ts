import { createHttpClient, type TypedDocument, ZeltoError } from "@zelto/client";
import { ZELTO_TOKEN, ZELTO_URL } from "$app/env/private";
import type { Locale } from "./site";

/** The deployment's HTTP actions URL; `/preview` checks tokens against it. */
export function zeltoUrl(): string {
  if (!ZELTO_URL) throw new Error("Set ZELTO_URL in examples/starter-sveltekit/.env.local");
  return ZELTO_URL;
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
  const url = zeltoUrl();
  const { preview } = event.locals;
  if (preview) {
    try {
      const drafts = createHttpClient({ url, token: preview, stega: true, fetch: event.fetch });
      return (await drafts.query(document, variables)).data;
    } catch (error) {
      // An expired preview link shows the published site.
      if (!(error instanceof ZeltoError) || error.code !== "UNAUTHENTICATED") throw error;
    }
  }
  if (!ZELTO_TOKEN) throw new Error("Set ZELTO_TOKEN in examples/starter-sveltekit/.env.local");
  const published = createHttpClient({ url, token: ZELTO_TOKEN, fetch: event.fetch });
  return (await published.query(document, variables)).data;
}

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];
