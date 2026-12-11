import { error } from "@sveltejs/kit";
import { POST } from "#lib/queries.ts";
import { localeChain, read } from "#lib/tessera.server.ts";
import type { PageServerLoad } from "./$types";

export const load: PageServerLoad = async (event) => {
  const variables = { slug: event.params.slug, locales: localeChain(event.params.locale) };
  const { post } = await read(event, POST, variables);
  if (!post) error(404, "Not found");
  return {
    title: post.seo?.metaTitle ?? post.title,
    description: post.seo?.metaDescription ?? post.excerpt,
    post,
    pageLive: { query: String(POST), variables },
  };
};
