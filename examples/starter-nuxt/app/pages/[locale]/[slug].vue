<script setup lang="ts">
/** Any published Page by slug, rendered from its blocks. */
import { clean } from "@tessera-cms/visual-editing/stega";

const route = useRoute();
const locale = useLocale();
const { data } = await useContent("page", () => ({
  slug: String(route.params.slug),
  locales: localeChain(locale.value),
}));
const page = computed(() => data.value?.page);
if (!page.value) throw createError({ statusCode: 404, statusMessage: "Not found" });
useSeoMeta({ title: () => clean(page.value?.title) ?? "Page" });
</script>

<template>
  <div v-if="page">
    <h1 class="mx-auto max-w-3xl px-6 pt-12 text-4xl font-bold">{{ page.title }}</h1>
    <PageBlocks :blocks="page.blocks" :page="{ id: page.id, model: 'Page' }" />
  </div>
</template>
