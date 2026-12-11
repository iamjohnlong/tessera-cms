<script lang="ts">
import Live from "#lib/components/Live.svelte";
import PostCard from "#lib/components/PostCard.svelte";

let { data } = $props();
const chip = (active: boolean) => [
  "rounded-full px-3 py-1 text-sm",
  active ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50",
];
</script>

<section class="mx-auto max-w-5xl px-6 py-12">
  <Live {...data.pageLive} />
  <h1 class="text-3xl font-bold">Blog</h1>
  <nav class="mt-6 flex flex-wrap gap-2" aria-label="Categories">
    <a href="/{data.locale}/blog" class={chip(!data.category)}>All</a>
    {#each data.categories as category (category)}
      <a href="/{data.locale}/blog?category={category}" class={chip(data.category === category)}>
        {category}
      </a>
    {/each}
  </nav>
  <div class="mt-8 grid gap-6 sm:grid-cols-2">
    {#each data.blog.posts as post (post.id)}
      <PostCard {post} locale={data.locale} />
    {:else}
      <p class="text-slate-500">No posts in this category yet.</p>
    {/each}
  </div>
</section>
