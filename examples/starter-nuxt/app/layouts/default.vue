<script setup lang="ts">
/** The page frame: header and footer from Site settings and the pages marked for navigation. */
import { clean } from "@tessera-cms/visual-editing/stega";
import { LOCALES } from "#shared/site";

const route = useRoute();
const locale = useLocale();
const preview = usePreview();
const { data: layout } = await useContent("layout", () => ({ locales: localeChain(locale.value) }));
const settings = computed(() => layout.value?.siteSettings);
// Preview reads carry stega; the document title gets the plain text.
const siteName = computed(() => clean(settings.value?.siteName) ?? "Tessera starter");
useHead({
  htmlAttrs: { lang: locale },
  bodyAttrs: { class: "min-h-screen bg-white font-sans text-slate-900 antialiased" },
  titleTemplate: (title) => (title ? `${clean(title)} · ${siteName.value}` : siteName.value),
});
// The same page in the other language.
const rest = computed(() => route.path.split("/").slice(2).join("/"));
/** `new` isn't available in templates. */
const hostname = (href: string) => new URL(href).hostname;
const NAV_CLASS = "text-sm text-slate-600 hover:text-slate-900";
</script>

<template>
  <div>
    <div
      v-if="preview"
      role="status"
      class="flex items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-900"
    >
      <TesseraOverlay />
      <span>Preview: showing drafts, updated as they're saved. Hover text to edit it.</span>
      <!-- A server route: a plain link, so the router doesn't handle it. -->
      <a :href="`/preview/exit?to=${route.path}`" class="font-medium underline">Exit preview</a>
    </div>
    <header class="border-b border-slate-200">
      <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
        <NuxtLink :to="`/${locale}`" class="flex flex-col">
          <span class="text-lg font-bold" :style="{ color: settings?.primaryColor?.css }">
            {{ settings?.siteName ?? "Tessera" }}
          </span>
          <span v-if="settings?.tagline" class="text-xs text-slate-500">{{ settings.tagline }}</span>
        </NuxtLink>
        <nav class="flex items-center gap-5" aria-label="Main">
          <NuxtLink :to="`/${locale}/blog`" :class="NAV_CLASS">Blog</NuxtLink>
          <NuxtLink :to="`/${locale}/events`" :class="NAV_CLASS">Events</NuxtLink>
          <template v-for="page in layout?.pages ?? []" :key="page.slug ?? ''">
            <NuxtLink
              v-if="page.slug && page.slug !== 'home'"
              :to="`/${locale}/${page.slug}`"
              :class="NAV_CLASS"
            >
              {{ page.title }}
            </NuxtLink>
          </template>
          <fieldset class="m-0 flex gap-1 border-0 p-0 text-xs">
            <legend class="sr-only">Language</legend>
            <NuxtLink
              v-for="other in LOCALES"
              :key="other"
              :to="{ path: `/${other}${rest ? `/${rest}` : ''}`, query: route.query }"
              :aria-current="other === locale ? 'true' : undefined"
              :class="[
                'rounded px-2 py-1 uppercase',
                other === locale ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-100',
              ]"
            >
              {{ other }}
            </NuxtLink>
          </fieldset>
        </nav>
      </div>
    </header>
    <main><slot /></main>
    <footer class="mt-24 border-t border-slate-200">
      <div
        class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-slate-500"
      >
        <span>
          Content from Tessera, live: publish in the Studio and this page updates by itself.
        </span>
        <div class="flex items-center gap-4">
          <a
            v-for="href in settings?.socialLinks ?? []"
            :key="href"
            :href="href"
            class="hover:text-slate-900"
          >
            {{ hostname(href) }}
          </a>
          <CtaLink v-if="settings?.footerCta" :cta="settings.footerCta" />
        </div>
      </div>
    </footer>
  </div>
</template>
