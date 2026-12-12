<script lang="ts">
import { richTextTree } from "@tessera-cms/client";
import CoverImage from "#lib/components/CoverImage.svelte";
import Live from "#lib/components/Live.svelte";
import RichText from "#lib/components/RichText.svelte";
import { formatDate, sourceAttributes } from "#lib/site.ts";

let { data } = $props();
const post = $derived(data.post);
const preview = $derived(data.preview !== null);
</script>

<article
  {...sourceAttributes(preview, { entry: post.id, model: "Post" })}
  class="mx-auto max-w-3xl px-6 py-12"
>
  <Live {...data.pageLive} />
  <a href="/{data.locale}/blog" class="text-sm text-indigo-600">← Blog</a>
  <div class="mt-6 flex flex-wrap items-center gap-2 text-xs text-slate-500">
    {#if post.category}
      <span class="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
        {post.category}
      </span>
    {/if}
    {#if post.difficulty}
      <span class="rounded-full bg-slate-100 px-2 py-0.5">{post.difficulty}</span>
    {/if}
    {#if post.publishedOn}<span>{formatDate(post.publishedOn, data.locale)}</span>{/if}
    {#if post.readingMinutes}<span>· {post.readingMinutes} min read</span>{/if}
    {#if post.rating !== null}<span>· ★ {post.rating.toFixed(1)}</span>{/if}
  </div>
  <h1 class="mt-3 text-4xl font-bold tracking-tight">{post.title}</h1>
  {#if post.coverImage}
    <CoverImage
      image={post.coverImage}
      eager
      class="mt-6 aspect-[40/21] rounded-xl"
      attrs={sourceAttributes(preview, { field: "coverImage" })}
    />
  {/if}
  {#if post.excerpt}<p class="mt-4 text-lg text-slate-600">{post.excerpt}</p>{/if}
  {#if data.locale !== "en" && !post.localizations.includes(data.locale)}
    <p class="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
      Not translated yet: showing the English version.
    </p>
  {/if}
  <!-- Rich text with its embeds (docs/RICH-TEXT.md): assets render as figures, Author entries
       and Callout components with the snippets below. -->
  <div class="prose-body mt-8">
    <RichText nodes={richTextTree(post.body)}>
      {#snippet entry(author)}
        <aside class="my-6 rounded-xl border border-slate-200 p-4">
          <strong>{author.name}</strong>
          {#if author.bio}<p class="mt-1 text-sm text-slate-600">{author.bio}</p>{/if}
        </aside>
      {/snippet}
      {#snippet component(item, inline)}
        {#if item.__typename === "Callout" && inline}
          <span class="rounded bg-indigo-50 px-1.5 py-0.5 text-sm font-medium text-indigo-800">
            {item.title}
          </span>
        {:else if item.__typename === "Callout"}
          <aside class="my-6 rounded-xl border-l-4 border-indigo-500 bg-indigo-50 px-5 py-4">
            <p class="m-0 font-semibold text-indigo-900">{item.title}</p>
            {#if item.body}<p class="m-0 mt-1 text-sm text-indigo-800">{item.body}</p>{/if}
          </aside>
        {/if}
      {/snippet}
    </RichText>
  </div>
  <div class="mt-8 flex flex-wrap gap-2 text-xs">
    {#each post.platforms ?? [] as platform (platform)}
      <span class="rounded bg-slate-100 px-2 py-1">{platform}</span>
    {/each}
    {#each post.tags ?? [] as tag (tag)}<span class="text-slate-500">#{tag}</span>{/each}
  </div>
  {#if post.author}
    <aside class="mt-12 flex items-start gap-4 rounded-xl border border-slate-200 p-5">
      <div
        class="flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white"
        style:background-color={post.author.avatarColor?.css ?? "#64748b"}
      >
        {post.author.name?.charAt(0)}
      </div>
      <div>
        <p class="font-semibold">{post.author.name}</p>
        {#if post.author.bio}
          <p class="mt-1 text-sm text-slate-600">{post.author.bio.replace(/\*\*/g, "")}</p>
        {/if}
        {#if post.author.website}
          <a href={post.author.website} class="mt-1 inline-block text-sm text-indigo-600">
            {new URL(post.author.website).hostname}
          </a>
        {/if}
      </div>
    </aside>
  {/if}
  {#if post.relatedPosts && post.relatedPosts.length > 0}
    <section class="mt-12">
      <h2 class="text-lg font-semibold">Related</h2>
      <ul class="mt-3 list-disc pl-5">
        {#each post.relatedPosts as related (related.slug)}
          {#if related.slug}
            <li>
              <a href="/{data.locale}/blog/{related.slug}" class="text-indigo-600 hover:underline">
                {related.title}
              </a>
            </li>
          {/if}
        {/each}
      </ul>
    </section>
  {/if}
</article>
