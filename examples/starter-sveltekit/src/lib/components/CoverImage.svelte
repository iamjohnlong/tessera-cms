<script lang="ts">
/**
 * An asset image at a fixed aspect ratio, cropped to fill it. Its blurred preview and dominant
 * color show until the file loads. `attrs` are extra attributes, e.g. its source in preview.
 */
import type { ImageFragment } from "#lib/tessera.gen.ts";

let {
  image,
  eager = false,
  attrs = {},
  class: className = "",
}: {
  image: ImageFragment & { url: string };
  eager?: boolean;
  attrs?: Record<string, string>;
  class?: string;
} = $props();
</script>

<img
  {...attrs}
  src={image.url}
  alt={image.alt ?? ""}
  width={image.width}
  height={image.height}
  loading={eager ? "eager" : "lazy"}
  decoding="async"
  class={["w-full object-cover", className]}
  style:background-color={image.dominantColor}
  style:background-image={image.lqip ? `url("${image.lqip}")` : null}
  style:background-size="cover"
/>
