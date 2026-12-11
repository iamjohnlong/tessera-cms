<script lang="ts">
/**
 * A page's modular content: one section per block, by component type. In preview mode each
 * block is marked (`data-tessera-block`), so the visual editing overlay can add, move and
 * remove blocks from the page.
 */

import type { Block } from "#lib/queries.ts";
import { sourceAttributes } from "#lib/site.ts";
import { page as route } from "$app/state";
import CtaLink from "./CtaLink.svelte";

let { blocks, page }: { blocks: Block[] | null; page: { id: string; model: string } } = $props();
const preview = $derived(route.data.preview !== null);
</script>

<div {...sourceAttributes(preview, { entry: page.id, model: page.model })}>
  {#each blocks ?? [] as block, index (index)}
    {@const mark = sourceAttributes(preview, {
      block: `blocks[${index}]`,
      blockType: block.__typename,
    })}
    {#if block.__typename === "Hero"}
      <section
        {...mark}
        class="px-6 py-24 text-white"
        style:background-color={block.backgroundColor?.css ?? "#1e293b"}
      >
        <div class="mx-auto max-w-4xl">
          <h1 class="text-4xl font-bold tracking-tight sm:text-5xl">{block.heading}</h1>
          {#if block.subheading}
            <p class="mt-4 max-w-2xl text-lg text-slate-200">{block.subheading}</p>
          {/if}
          {#if block.cta}
            <div class="mt-8"><CtaLink cta={block.cta} /></div>
          {/if}
        </div>
      </section>
    {:else if block.__typename === "Quote"}
      <figure {...mark} class="mx-auto max-w-3xl px-6 py-16 text-center">
        <blockquote class="text-2xl font-medium text-slate-900">“{block.text}”</blockquote>
        {#if block.attribution}
          <figcaption class="mt-4 text-slate-500">— {block.attribution}</figcaption>
        {/if}
      </figure>
    {:else if block.__typename === "Gallery"}
      <section {...mark} class="mx-auto max-w-5xl px-6 py-12">
        <div
          {...sourceAttributes(preview, { field: `blocks[${index}].imageUrls` })}
          class="grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          {#each block.imageUrls ?? [] as url (url)}
            <div
              class="flex aspect-video items-center justify-center rounded-lg bg-slate-100 p-3 text-center text-xs break-all text-slate-500"
            >
              {url}
            </div>
          {/each}
        </div>
        {#if block.caption}
          <p class="mt-3 text-center text-sm text-slate-500">{block.caption}</p>
        {/if}
      </section>
    {:else if block.__typename === "CallToAction"}
      <section {...mark} class="mx-auto max-w-3xl px-6 py-12 text-center">
        <CtaLink cta={block} />
      </section>
    {/if}
  {/each}
</div>
