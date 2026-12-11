import { error } from "@sveltejs/kit";
import { PAGE } from "#lib/queries.ts";
import { localeChain, read } from "#lib/tessera.server.ts";
import type { PageServerLoad } from "./$types";

/** Any published Page by slug, rendered from its blocks. */
export const load: PageServerLoad = async (event) => {
  const variables = { slug: event.params.slug, locales: localeChain(event.params.locale) };
  const { page } = await read(event, PAGE, variables);
  if (!page) error(404, "Not found");
  return { title: page.title, page, pageLive: { query: String(PAGE), variables } };
};
