import { createFileRoute, notFound } from "@tanstack/solid-router";
import { clean } from "@tessera/visual-editing/stega";
import { Show } from "solid-js";
import { Blocks } from "~/components/Blocks";
import { PAGE, type PageData } from "~/lib/queries";
import { createLive, localeChain, tesseraFor } from "~/lib/tessera";

/** Any published Page by slug, rendered from its blocks. */
export const Route = createFileRoute("/$slug")({
  loaderDeps: ({ search }) => ({ locale: search.locale, preview: search.preview }),
  loader: async ({ params, deps }) => {
    const data = await tesseraFor(deps.preview).request<PageData>(PAGE, {
      slug: params.slug,
      locales: localeChain(deps.locale),
    });
    if (!data.page) throw notFound();
    return data;
  },
  // Preview reads carry stega; the document title gets the plain text.
  head: ({ loaderData }) => ({ meta: [{ title: clean(loaderData?.page?.title) ?? "Page" }] }),
  component: PageRoute,
});

function PageRoute() {
  const params = Route.useParams();
  const search = Route.useSearch();
  const data = createLive(
    PAGE,
    () => ({ slug: params().slug, locales: localeChain(search().locale) }),
    Route.useLoaderData(),
    () => search().preview,
  );
  return (
    <Show when={data().page}>
      {(page) => (
        <>
          <h1 class="mx-auto max-w-3xl px-6 pt-12 text-4xl font-bold">{page().title}</h1>
          <Blocks blocks={page().blocks} page={{ id: page().id, model: "Page" }} />
        </>
      )}
    </Show>
  );
}
