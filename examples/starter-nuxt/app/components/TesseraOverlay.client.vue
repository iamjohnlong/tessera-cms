<script setup lang="ts">
/**
 * Visual editing (docs/VISUAL-EDITING.md), mounted in preview mode only (and only in the
 * browser): the overlay outlines content on hover and links it to the Studio; inside the
 * Studio's preview, a click focuses the field.
 */
import { enableVisualEditing } from "@tessera-cms/visual-editing";

let overlay: { disable(): void } | undefined;
onMounted(() => {
  overlay = enableVisualEditing();
});
onUnmounted(() => overlay?.disable());
</script>

<template>
  <span hidden />
</template>
