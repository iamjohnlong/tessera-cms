<script setup lang="ts">
import type { Category } from "#shared/tessera.gen";

const CATEGORIES = ["News", "Guides", "Releases"] as const satisfies readonly Category[];

const route = useRoute();
const locale = useLocale();
// `?category=Guides` filters the list in the query.
const category = computed(() => CATEGORIES.find((candidate) => candidate === route.query.category));
const { data: blog } = await useContent("blog", () => ({
  locales: localeChain(locale.value),
  ...(category.value ? { where: { category: category.value } } : {}),
}));
useSeoMeta({ title: "Blog" });
const chip = (active: boolean) => [
  "rounded-full px-3 py-1 text-sm",
  active ? "bg-slate-900 text-white" : "border border-slate-200 text-slate-600 hover:bg-slate-50",
];
</script>

<template>
  <section class="mx-auto max-w-5xl px-6 py-12">
    <h1 class="text-3xl font-bold">Blog</h1>
    <nav class="mt-6 flex flex-wrap gap-2" aria-label="Categories">
      <NuxtLink :to="`/${locale}/blog`" :class="chip(!category)">All</NuxtLink>
      <NuxtLink
        v-for="candidate in CATEGORIES"
        :key="candidate"
        :to="{ path: `/${locale}/blog`, query: { category: candidate } }"
        :class="chip(category === candidate)"
      >
        {{ candidate }}
      </NuxtLink>
    </nav>
    <div class="mt-8 grid gap-6 sm:grid-cols-2">
      <p v-if="blog?.posts.length === 0" class="text-slate-500">No posts in this category yet.</p>
      <PostCard v-for="post in blog?.posts ?? []" :key="post.id" :post="post" :locale="locale" />
    </div>
  </section>
</template>
