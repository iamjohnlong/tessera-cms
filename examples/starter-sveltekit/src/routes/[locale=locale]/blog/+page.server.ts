import { BLOG } from "#lib/queries.ts";
import type { Category } from "#lib/tessera.gen.ts";
import { localeChain, read } from "#lib/tessera.server.ts";
import type { PageServerLoad } from "./$types";

const CATEGORIES = ["News", "Guides", "Releases"] as const satisfies readonly Category[];

export const load: PageServerLoad = async (event) => {
  // `?category=Guides` filters the list in the query.
  const wanted = event.url.searchParams.get("category");
  const category = CATEGORIES.find((candidate) => candidate === wanted) ?? null;
  const variables = {
    locales: localeChain(event.params.locale),
    ...(category ? { where: { category } } : {}),
  };
  return {
    title: "Blog",
    categories: CATEGORIES,
    category,
    blog: await read(event, BLOG, variables),
    pageLive: { query: String(BLOG), variables },
  };
};
