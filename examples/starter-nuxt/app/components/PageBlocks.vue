<script setup lang="ts">
/**
 * A page's modular content: one section per block, by component type. In preview mode each
 * block is marked (`data-tessera-block`), so the visual editing overlay can add, move and remove
 * blocks from the page.
 */
import type { Block } from "#shared/queries";

defineProps<{ blocks: Block[] | null; page: { id: string; model: string } }>();
const source = useSource();
</script>

<template>
  <div v-bind="source({ entry: page.id, model: page.model })">
    <template v-for="(block, index) in blocks ?? []" :key="index">
      <section
        v-if="block.__typename === 'Hero'"
        v-bind="source({ block: `blocks[${index}]`, blockType: 'Hero' })"
        class="px-6 py-24 text-white"
        :style="{ backgroundColor: block.backgroundColor?.css ?? '#1e293b' }"
      >
        <div class="mx-auto max-w-4xl">
          <h1 class="text-4xl font-bold tracking-tight sm:text-5xl">{{ block.heading }}</h1>
          <p v-if="block.subheading" class="mt-4 max-w-2xl text-lg text-slate-200">
            {{ block.subheading }}
          </p>
          <div v-if="block.cta" class="mt-8"><CtaLink :cta="block.cta" /></div>
        </div>
      </section>
      <figure
        v-else-if="block.__typename === 'Quote'"
        v-bind="source({ block: `blocks[${index}]`, blockType: 'Quote' })"
        class="mx-auto max-w-3xl px-6 py-16 text-center"
      >
        <blockquote class="text-2xl font-medium text-slate-900">“{{ block.text }}”</blockquote>
        <figcaption v-if="block.attribution" class="mt-4 text-slate-500">
          — {{ block.attribution }}
        </figcaption>
      </figure>
      <section
        v-else-if="block.__typename === 'Gallery'"
        v-bind="source({ block: `blocks[${index}]`, blockType: 'Gallery' })"
        class="mx-auto max-w-5xl px-6 py-12"
      >
        <div
          v-bind="source({ field: `blocks[${index}].imageUrls` })"
          class="grid grid-cols-1 gap-4 sm:grid-cols-3"
        >
          <div
            v-for="url in block.imageUrls ?? []"
            :key="url"
            class="flex aspect-video items-center justify-center rounded-lg bg-slate-100 p-3 text-center text-xs break-all text-slate-500"
          >
            {{ url }}
          </div>
        </div>
        <p v-if="block.caption" class="mt-3 text-center text-sm text-slate-500">
          {{ block.caption }}
        </p>
      </section>
      <section
        v-else-if="block.__typename === 'CallToAction'"
        v-bind="source({ block: `blocks[${index}]`, blockType: 'CallToAction' })"
        class="mx-auto max-w-3xl px-6 py-12 text-center"
      >
        <CtaLink :cta="block" />
      </section>
    </template>
  </div>
</template>
