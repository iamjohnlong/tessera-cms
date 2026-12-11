<script lang="ts">
import { type Locale, sourceAttributes } from "#lib/site.ts";
import type { PostSummaryFragment } from "#lib/tessera.gen.ts";
import { page } from "$app/state";
import CoverImage from "./CoverImage.svelte";

let { post, locale }: { post: PostSummaryFragment; locale: Locale } = $props();
const preview = $derived(page.data.preview !== null);
</script>

<article
  {...sourceAttributes(preview, { entry: post.id, model: "Post" })}
  class="flex flex-col overflow-hidden rounded-xl border border-slate-200"
>
  {#if post.coverImage}
    <CoverImage
      image={post.coverImage}
      class="aspect-[40/21]"
      attrs={sourceAttributes(preview, { field: "coverImage" })}
    />
  {/if}
  <div class="flex flex-1 flex-col gap-2 p-5">
    <div class="flex items-center gap-2 text-xs text-slate-500">
      {#if post.category}
        <span class="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
          {post.category}
        </span>
      {/if}
      {#if post.readingMinutes}<span>{post.readingMinutes} min read</span>{/if}
    </div>
    <h3 class="text-lg font-semibold">
      {#if post.slug}
        <a href="/{locale}/blog/{post.slug}" class="hover:underline">{post.title}</a>
      {:else}
        {post.title}
      {/if}
    </h3>
    {#if post.excerpt}<p class="text-sm text-slate-600">{post.excerpt}</p>{/if}
    <div class="mt-auto flex flex-wrap items-center gap-2 pt-2 text-xs text-slate-500">
      {#if post.author}<span>by {post.author.name}</span>{/if}
      {#each post.tags ?? [] as tag (tag)}<span>#{tag}</span>{/each}
    </div>
  </div>
</article>
