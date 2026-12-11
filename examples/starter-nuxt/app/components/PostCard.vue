<script setup lang="ts">
import type { Locale } from "#shared/site";
import type { PostSummaryFragment } from "#shared/tessera.gen";

defineProps<{ post: PostSummaryFragment; locale: Locale }>();
const source = useSource();
</script>

<template>
  <article
    v-bind="source({ entry: post.id, model: 'Post' })"
    class="flex flex-col overflow-hidden rounded-xl border border-slate-200"
  >
    <CoverImage
      v-if="post.coverImage"
      :image="post.coverImage"
      class="aspect-[40/21]"
      :attrs="source({ field: 'coverImage' })"
    />
    <div class="flex flex-1 flex-col gap-2 p-5">
      <div class="flex items-center gap-2 text-xs text-slate-500">
        <span
          v-if="post.category"
          class="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700"
        >
          {{ post.category }}
        </span>
        <span v-if="post.readingMinutes">{{ post.readingMinutes }} min read</span>
      </div>
      <h3 class="text-lg font-semibold">
        <NuxtLink v-if="post.slug" :to="`/${locale}/blog/${post.slug}`" class="hover:underline">
          {{ post.title }}
        </NuxtLink>
        <template v-else>{{ post.title }}</template>
      </h3>
      <p v-if="post.excerpt" class="text-sm text-slate-600">{{ post.excerpt }}</p>
      <div class="mt-auto flex flex-wrap items-center gap-2 pt-2 text-xs text-slate-500">
        <span v-if="post.author">by {{ post.author.name }}</span>
        <span v-for="tag in post.tags ?? []" :key="tag">#{{ tag }}</span>
      </div>
    </div>
  </article>
</template>
