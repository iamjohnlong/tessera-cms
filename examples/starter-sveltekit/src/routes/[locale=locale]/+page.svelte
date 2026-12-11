<script lang="ts">
import Blocks from "#lib/components/Blocks.svelte";
import Live from "#lib/components/Live.svelte";
import PostCard from "#lib/components/PostCard.svelte";

let { data } = $props();
const home = $derived(data.home);
const featured = $derived(home.page?.featured ?? []);
</script>

<Live {...data.pageLive} />
{#if home.page}
  <Blocks blocks={home.page.blocks} page={{ id: home.page.id, model: "Page" }} />
{:else}
  <p class="px-6 py-24 text-center text-slate-500">Publish a page with slug "home".</p>
{/if}
<section class="mx-auto max-w-5xl px-6 py-12">
  <div class="mb-6 flex items-baseline justify-between">
    <h2 class="text-2xl font-semibold">Latest posts</h2>
    <a href="/{data.locale}/blog" class="text-sm text-indigo-600">All posts →</a>
  </div>
  <div class="grid gap-6 sm:grid-cols-3">
    {#each home.posts as post (post.id)}
      <PostCard {post} locale={data.locale} />
    {/each}
  </div>
</section>
{#if featured.length > 0}
  <section class="mx-auto max-w-5xl px-6 py-12">
    <h2 class="mb-4 text-2xl font-semibold">Featured</h2>
    <ul class="flex flex-wrap gap-3">
      {#each featured as item (`${item.__typename}:${item.slug}`)}
        <li class="rounded-full border border-slate-200 px-4 py-2 text-sm">
          {#if item.__typename === "Author"}
            <span>Author: {item.name}</span>
          {:else if item.slug}
            <a href="/{data.locale}/blog/{item.slug}" class="hover:underline">{item.title}</a>
          {:else}
            <span>{item.title}</span>
          {/if}
        </li>
      {/each}
    </ul>
  </section>
{/if}
