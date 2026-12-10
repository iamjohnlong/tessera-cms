import { createFileRoute, Link } from "@tanstack/solid-router";
import { For } from "solid-js";
import { z } from "zod";
import { PostCard } from "~/components/PostCard";
import { BLOG } from "~/lib/queries";
import { createLive, type Locale, localeChain, tesseraFor } from "~/lib/tessera";
import type { Category } from "~/lib/tessera.gen";

const CATEGORIES = ["News", "Guides", "Releases"] as const satisfies readonly Category[];

const variablesFor = (locale: Locale, category: Category | undefined) => ({
  locales: localeChain(locale),
  ...(category ? { where: { category } } : {}),
});

export const Route = createFileRoute("/blog/")({
  validateSearch: z.object({ category: z.enum(CATEGORIES).optional() }),
  loaderDeps: ({ search }) => ({
    locale: search.locale,
    preview: search.preview,
    category: search.category,
  }),
  loader: ({ deps }) =>
    tesseraFor(deps.preview).request(BLOG, variablesFor(deps.locale, deps.category)),
  head: () => ({ meta: [{ title: "Blog" }] }),
  component: BlogPage,
});

function BlogPage() {
  const search = Route.useSearch();
  const blog = createLive(
    BLOG,
    () => variablesFor(search().locale, search().category),
    Route.useLoaderData(),
    () => search().preview,
  );
  const chip = (active: boolean) =>
    `rounded-full px-3 py-1 text-sm ${active ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50"}`;

  return (
    <section class="mx-auto max-w-5xl px-6 py-12">
      <h1 class="text-3xl font-bold">Blog</h1>
      <nav class="mt-6 flex flex-wrap gap-2" aria-label="Categories">
        <Link
          to="/blog"
          search={(prev) => ({ locale: prev.locale })}
          class={chip(!search().category)}
        >
          All
        </Link>
        <For each={CATEGORIES}>
          {(category) => (
            <Link
              to="/blog"
              search={(prev) => ({ locale: prev.locale, category })}
              class={chip(search().category === category)}
            >
              {category}
            </Link>
          )}
        </For>
      </nav>
      <div class="mt-8 grid gap-6 sm:grid-cols-2">
        <For
          each={blog().posts}
          fallback={<p class="text-slate-500">No posts in this category yet.</p>}
        >
          {(post) => <PostCard post={post} />}
        </For>
      </div>
    </section>
  );
}
