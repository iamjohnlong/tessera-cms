<script setup lang="ts">
const locale = useLocale();
const { data: home } = await useContent("home", () => ({ locales: localeChain(locale.value) }));
const featured = computed(() => home.value?.page?.featured ?? []);
</script>

<template>
  <div v-if="home">
    <PageBlocks
      v-if="home.page"
      :blocks="home.page.blocks"
      :page="{ id: home.page.id, model: 'Page' }"
    />
    <p v-else class="px-6 py-24 text-center text-slate-500">Publish a page with slug "home".</p>
    <section class="mx-auto max-w-5xl px-6 py-12">
      <div class="mb-6 flex items-baseline justify-between">
        <h2 class="text-2xl font-semibold">Latest posts</h2>
        <NuxtLink :to="`/${locale}/blog`" class="text-sm text-indigo-600">All posts →</NuxtLink>
      </div>
      <div class="grid gap-6 sm:grid-cols-3">
        <PostCard v-for="post in home.posts" :key="post.id" :post="post" :locale="locale" />
      </div>
    </section>
    <section v-if="featured.length > 0" class="mx-auto max-w-5xl px-6 py-12">
      <h2 class="mb-4 text-2xl font-semibold">Featured</h2>
      <ul class="flex flex-wrap gap-3">
        <li
          v-for="item in featured"
          :key="`${item.__typename}:${item.slug}`"
          class="rounded-full border border-slate-200 px-4 py-2 text-sm"
        >
          <span v-if="item.__typename === 'Author'">Author: {{ item.name }}</span>
          <NuxtLink v-else-if="item.slug" :to="`/${locale}/blog/${item.slug}`" class="hover:underline">
            {{ item.title }}
          </NuxtLink>
          <span v-else>{{ item.title }}</span>
        </li>
      </ul>
    </section>
  </div>
</template>
