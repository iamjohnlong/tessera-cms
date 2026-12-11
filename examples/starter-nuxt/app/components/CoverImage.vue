<script setup lang="ts">
/**
 * An asset image at a fixed aspect ratio, cropped to fill it. Its blurred preview and dominant
 * color show until the file loads. `attrs` are extra attributes, e.g. its source in preview mode.
 */
import type { ImageFragment } from "#shared/tessera.gen";

defineProps<{
  image: ImageFragment & { url: string };
  eager?: boolean;
  attrs?: Record<string, string>;
}>();
</script>

<template>
  <img
    v-bind="attrs"
    :src="image.url"
    :alt="image.alt ?? ''"
    :width="image.width ?? undefined"
    :height="image.height ?? undefined"
    :loading="eager ? 'eager' : 'lazy'"
    decoding="async"
    class="w-full object-cover"
    :style="{
      backgroundColor: image.dominantColor ?? undefined,
      backgroundImage: image.lqip ? `url(&quot;${image.lqip}&quot;)` : undefined,
      backgroundSize: 'cover',
    }"
  />
</template>
