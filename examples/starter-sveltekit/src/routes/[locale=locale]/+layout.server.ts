import { LAYOUT } from "#lib/queries.ts";
import { localeChain, read } from "#lib/tessera.server.ts";
import type { LayoutServerLoad } from "./$types";

/** Site settings and navigation, plus what every page needs: the locale and the preview token. */
export const load: LayoutServerLoad = async (event) => {
  const variables = { locales: localeChain(event.params.locale) };
  return {
    locale: event.params.locale,
    // The token came from the visitor's own preview link; the browser follows drafts with it.
    preview: event.locals.preview,
    layout: await read(event, LAYOUT, variables),
    live: { query: String(LAYOUT), variables },
  };
};
