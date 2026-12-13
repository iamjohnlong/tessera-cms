import { createFileRoute, Link, notFound } from "@tanstack/solid-router";
import { RichText } from "@tessera-cms/client/solid";
import { clean } from "@tessera-cms/visual-editing/stega";
import { For, Show } from "solid-js";
import { AssetFigure, Image } from "~/components/Image";
import { POST } from "~/lib/queries";
import { createLive, formatDate, localeChain, tesseraFor } from "~/lib/tessera";
import { useSourceAttributes } from "~/lib/visualEditing";

export const Route = createFileRoute("/blog/$slug")({
  loaderDeps: ({ search }) => ({ locale: search.locale, preview: search.preview }),
  loader: async ({ params, deps }) => {
    const data = await tesseraFor(deps.preview).request(POST, {
      slug: params.slug,
      locales: localeChain(deps.locale),
    });
    if (!data.post) throw notFound();
    return data;
  },
  // Preview reads carry stega; meta tags get the plain text.
  head: ({ loaderData }) => {
    const post = clean(loaderData?.post);
    return {
      meta: [
        { title: post?.seo?.metaTitle ?? post?.title ?? "Post" },
        { name: "description", content: post?.seo?.metaDescription ?? post?.excerpt ?? "" },
      ],
    };
  },
  component: PostPage,
});

function PostPage() {
  const params = Route.useParams();
  const search = Route.useSearch();
  const data = createLive(
    POST,
    () => ({ slug: params().slug, locales: localeChain(search().locale) }),
    Route.useLoaderData(),
    () => search().preview,
  );
  const source = useSourceAttributes();

  return (
    <Show
      when={data().post}
      fallback={<p class="px-6 py-24 text-center text-slate-500">This post was unpublished.</p>}
    >
      {(post) => (
        <article
          {...source({ entry: post().id, model: "Post" })}
          class="mx-auto max-w-3xl px-6 py-12"
        >
          <Link
            to="/blog"
            search={(prev) => ({ locale: prev.locale })}
            class="text-sm text-indigo-600"
          >
            ← Blog
          </Link>
          <div class="mt-6 flex flex-wrap items-center gap-2 text-xs text-slate-500">
            <Show when={post().category}>
              <span class="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                {post().category}
              </span>
            </Show>
            <Show when={post().difficulty}>
              <span class="rounded-full bg-slate-100 px-2 py-0.5">{post().difficulty}</span>
            </Show>
            <Show when={post().publishedOn}>
              {(date) => <span>{formatDate(date(), search().locale)}</span>}
            </Show>
            <Show when={post().readingMinutes}>
              <span>· {post().readingMinutes} min read</span>
            </Show>
            <Show when={post().rating !== null}>
              <span>· ★ {post().rating?.toFixed(1)}</span>
            </Show>
          </div>
          <h1 class="mt-3 text-4xl font-bold tracking-tight">{post().title}</h1>
          <Show when={post().coverImage}>
            {(image) => (
              <Image
                image={image()}
                eager
                sizes="(min-width: 48rem) 45rem, 100vw"
                class="mt-6 aspect-[40/21] w-full rounded-xl object-cover"
                attrs={source({ field: "coverImage" })}
              />
            )}
          </Show>
          <Show when={post().excerpt}>
            <p class="mt-4 text-lg text-slate-600">{post().excerpt}</p>
          </Show>
          <Show when={search().locale !== "en" && !post().localizations.includes(search().locale)}>
            <p class="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Not translated yet: showing the English version.
            </p>
          </Show>
          {/* Rich text with its embeds (docs/RICH-TEXT.md): assets render as figures, Author
              entries and Callout components with the components below. */}
          <RichText
            class="prose-body mt-8"
            content={post().body}
            renderers={{
              asset: AssetFigure,
              entry: (props) => (
                <aside class="my-6 rounded-xl border border-slate-200 p-4">
                  <strong>{props.entry.name}</strong>
                  <Show when={props.entry.bio}>
                    <p class="mt-1 text-sm text-slate-600">{props.entry.bio}</p>
                  </Show>
                </aside>
              ),
              components: {
                Callout: (props) => (
                  <Show
                    when={!props.inline}
                    fallback={
                      <span class="rounded bg-indigo-50 px-1.5 py-0.5 text-sm font-medium text-indigo-800">
                        {props.item.title}
                      </span>
                    }
                  >
                    <aside class="my-6 rounded-xl border-l-4 border-indigo-500 bg-indigo-50 px-5 py-4">
                      <p class="m-0 font-semibold text-indigo-900">{props.item.title}</p>
                      <Show when={props.item.body}>
                        <p class="m-0 mt-1 text-sm text-indigo-800">{props.item.body}</p>
                      </Show>
                    </aside>
                  </Show>
                ),
              },
            }}
          />
          <div class="mt-8 flex flex-wrap gap-2 text-xs">
            <For each={post().platforms}>
              {(platform) => <span class="rounded bg-slate-100 px-2 py-1">{platform}</span>}
            </For>
            <For each={post().tags}>{(tag) => <span class="text-slate-500">#{tag}</span>}</For>
          </div>
          <Show when={post().author}>
            {(author) => (
              <aside class="mt-12 flex items-start gap-4 rounded-xl border border-slate-200 p-5">
                <div
                  class="flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white"
                  style={{ "background-color": author().avatarColor?.css ?? "#64748b" }}
                >
                  {author().name?.charAt(0)}
                </div>
                <div>
                  <p class="font-semibold">{author().name}</p>
                  <Show when={author().bio}>
                    <p class="mt-1 text-sm text-slate-600">{author().bio?.replace(/\*\*/g, "")}</p>
                  </Show>
                  <Show when={author().website}>
                    {(website) => (
                      <a href={website()} class="mt-1 inline-block text-sm text-indigo-600">
                        {new URL(website()).hostname}
                      </a>
                    )}
                  </Show>
                </div>
              </aside>
            )}
          </Show>
          <Show when={(post().relatedPosts?.length ?? 0) > 0}>
            <section class="mt-12">
              <h2 class="text-lg font-semibold">Related</h2>
              <ul class="mt-3 list-disc pl-5">
                <For each={post().relatedPosts}>
                  {(related) => (
                    <Show when={related.slug}>
                      {(slug) => (
                        <li>
                          <Link
                            to="/blog/$slug"
                            params={{ slug: slug() }}
                            search={(prev) => ({ locale: prev.locale })}
                            class="text-indigo-600 hover:underline"
                          >
                            {related.title}
                          </Link>
                        </li>
                      )}
                    </Show>
                  )}
                </For>
              </ul>
            </section>
          </Show>
        </article>
      )}
    </Show>
  );
}
