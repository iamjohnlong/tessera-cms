<script setup lang="ts">
import type { CallToActionFieldsFragment } from "#shared/tessera.gen";

defineProps<{ cta: CallToActionFieldsFragment }>();

const CTA_CLASSES: Record<string, string> = {
  Primary: "bg-indigo-600 text-white hover:bg-indigo-500",
  Secondary: "border border-slate-300 bg-white text-slate-900 hover:bg-slate-50",
  Link: "text-indigo-600 underline",
};
</script>

<template>
  <a
    :href="cta.url ?? undefined"
    :class="['inline-flex rounded-md px-4 py-2 text-sm font-medium', CTA_CLASSES[cta.style ?? 'Primary']]"
  >
    {{ cta.label }}
  </a>
</template>
