import { createFileRoute, Link } from "@tanstack/solid-router";
import { For, Show } from "solid-js";
import { Blocks } from "~/components/Blocks";
import { PostCard } from "~/components/PostCard";
import { HOME } from "~/lib/queries";
import { createLive, localeChain, tesseraFor } from "~/lib/tessera";

export const Route = createFileRoute("/")({
  loaderDeps: ({ search }) => ({ locale: search.locale, preview: search.preview }),
  loader: ({ deps }) =>
    tesseraFor(deps.preview).request(HOME, { locales: localeChain(deps.locale) }),
  component: HomePage,
});

function HomePage() {
  const search = Route.useSearch();
  const home = createLive(
    HOME,
    () => ({ locales: localeChain(search().locale) }),
    Route.useLoaderData(),
    () => search().preview,
  );

  return (
    <>
      <Show
        when={home().page}
        fallback={
          <p class="px-6 py-24 text-center text-slate-500">Publish a page with slug "home".</p>
        }
      >
        {(page) => <Blocks blocks={page().blocks} page={{ id: page().id, model: "Page" }} />}
      </Show>
      <section class="mx-auto max-w-5xl px-6 py-12">
        <div class="mb-6 flex items-baseline justify-between">
          <h2 class="text-2xl font-semibold">Latest posts</h2>
          <Link
            to="/blog"
            search={(prev) => ({ locale: prev.locale })}
            class="text-sm text-indigo-600"
          >
            All posts →
          </Link>
        </div>
        <div class="grid gap-6 sm:grid-cols-3">
          <For each={home().posts}>{(post) => <PostCard post={post} />}</For>
        </div>
      </section>
      <Show when={(home().page?.featured?.length ?? 0) > 0}>
        <section class="mx-auto max-w-5xl px-6 py-12">
          <h2 class="mb-4 text-2xl font-semibold">Featured</h2>
          <ul class="flex flex-wrap gap-3">
            <For each={home().page?.featured ?? []}>
              {(item) => (
                <li class="rounded-full border border-slate-200 px-4 py-2 text-sm">
                  {item.__typename === "Author" ? (
                    <span>Author: {item.name}</span>
                  ) : item.slug ? (
                    <Link
                      to="/blog/$slug"
                      params={{ slug: item.slug }}
                      search={(prev) => ({ locale: prev.locale })}
                      class="hover:underline"
                    >
                      {item.title}
                    </Link>
                  ) : (
                    <span>{item.title}</span>
                  )}
                </li>
              )}
            </For>
          </ul>
        </section>
      </Show>
    </>
  );
}
