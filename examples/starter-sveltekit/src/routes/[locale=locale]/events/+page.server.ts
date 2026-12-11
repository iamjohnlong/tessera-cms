import { EVENTS } from "#lib/queries.ts";
import { localeChain, read } from "#lib/tessera.server.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  // "Now", rounded to the hour, so the live query's variables stay stable while the page is open.
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const variables = { now: now.toISOString(), locales: localeChain(event.params.locale) };
  return {
    title: "Events",
    events: await read(event, EVENTS, variables),
    pageLive: { query: String(EVENTS), variables },
  };
};
