<script setup lang="ts">
/** An entry embedded in rich text (an Author). */
defineProps<{ entry: { name?: string | null; bio?: string | null } }>();
</script>

<template>
  <aside class="my-6 rounded-xl border border-slate-200 p-4">
    <strong>{{ entry.name }}</strong>
    <p v-if="entry.bio" class="mt-1 text-sm text-slate-600">{{ entry.bio }}</p>
  </aside>
</template>
