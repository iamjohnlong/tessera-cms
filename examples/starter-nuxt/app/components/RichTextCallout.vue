<script setup lang="ts">
/** A Callout component embedded in rich text, as a block or inside a line of text. */
defineProps<{ item: { title?: string | null; body?: string | null }; inline: boolean }>();
</script>

<template>
  <span
    v-if="inline"
    class="rounded bg-indigo-50 px-1.5 py-0.5 text-sm font-medium text-indigo-800"
  >
    {{ item.title }}
  </span>
  <aside v-else class="my-6 rounded-xl border-l-4 border-indigo-500 bg-indigo-50 px-5 py-4">
    <p class="m-0 font-semibold text-indigo-900">{{ item.title }}</p>
    <p v-if="item.body" class="m-0 mt-1 text-sm text-indigo-800">{{ item.body }}</p>
  </aside>
</template>
