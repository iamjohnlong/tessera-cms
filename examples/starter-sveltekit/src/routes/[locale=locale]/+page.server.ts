import { HOME } from "#lib/queries.ts";
import { localeChain, read } from "#lib/zelto.server.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  const variables = { locales: localeChain(event.params.locale) };
  return { home: await read(event, HOME, variables), pageLive: { query: String(HOME), variables } };
};
