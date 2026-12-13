import { Link } from "@tanstack/solid-router";
import { For, Show } from "solid-js";
import type { PostSummaryFragment } from "~/lib/tessera.gen";
import { useSourceAttributes } from "~/lib/visualEditing";
import { Image } from "./Image";

export function PostCard(props: { post: PostSummaryFragment }) {
  const source = useSourceAttributes();
  return (
    <article
      {...source({ entry: props.post.id, model: "Post" })}
      class="flex flex-col overflow-hidden rounded-xl border border-slate-200"
    >
      <Show when={props.post.coverImage}>
        {(image) => (
          <Image
            image={image()}
            sizes="(min-width: 64rem) 21rem, (min-width: 40rem) 50vw, 100vw"
            class="aspect-[40/21] w-full object-cover"
            attrs={source({ field: "coverImage" })}
          />
        )}
      </Show>
      <div class="flex flex-1 flex-col gap-2 p-5">
        <div class="flex items-center gap-2 text-xs text-slate-500">
          <Show when={props.post.category}>
            <span class="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
              {props.post.category}
            </span>
          </Show>
          <Show when={props.post.readingMinutes}>
            <span>{props.post.readingMinutes} min read</span>
          </Show>
        </div>
        <h3 class="text-lg font-semibold">
          <Show when={props.post.slug} fallback={props.post.title}>
            {(slug) => (
              <Link
                to="/blog/$slug"
                params={{ slug: slug() }}
                search={(prev) => ({ locale: prev.locale })}
                class="hover:underline"
              >
                {props.post.title}
              </Link>
            )}
          </Show>
        </h3>
        <Show when={props.post.excerpt}>
          <p class="text-sm text-slate-600">{props.post.excerpt}</p>
        </Show>
        <div class="mt-auto flex flex-wrap items-center gap-2 pt-2 text-xs text-slate-500">
          <Show when={props.post.author}>{(author) => <span>by {author().name}</span>}</Show>
          <For each={props.post.tags}>{(tag) => <span>#{tag}</span>}</For>
        </div>
      </div>
    </article>
  );
}
