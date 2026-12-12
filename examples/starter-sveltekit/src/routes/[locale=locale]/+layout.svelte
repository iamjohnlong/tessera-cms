<script lang="ts">
import "../../app.css";
import { clean } from "@tessera-cms/visual-editing/stega";
import CtaLink from "#lib/components/CtaLink.svelte";
import Live from "#lib/components/Live.svelte";
import VisualEditing from "#lib/components/VisualEditing.svelte";
import { LOCALES } from "#lib/site.ts";
import { page } from "$app/state";

let { data, children } = $props();
const settings = $derived(data.layout.siteSettings);
// Preview reads carry stega; the document title gets the plain text.
const siteName = $derived(clean(settings?.siteName) ?? "Tessera starter");
// The same page in the other language.
const rest = $derived(page.url.pathname.split("/").slice(2).join("/"));
const NAV_CLASS = "text-sm text-slate-600 hover:text-slate-900";
</script>

<svelte:head>
  <title>{page.data.title ? `${clean(page.data.title)} · ${siteName}` : siteName}</title>
  {#if page.data.description}
    <meta name="description" content={clean(page.data.description)} />
  {/if}
</svelte:head>

<Live {...data.live} />
{#if data.preview}
  <VisualEditing />
  <div
    role="status"
    class="flex items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-900"
  >
    <span>Preview: showing drafts, updated as they're saved. Hover text to edit it.</span>
    <a
      href="/preview/exit?to={page.url.pathname}"
      data-sveltekit-reload
      class="font-medium underline"
    >
      Exit preview
    </a>
  </div>
{/if}
<header class="border-b border-slate-200">
  <div class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
    <a href="/{data.locale}" class="flex flex-col">
      <span class="text-lg font-bold" style:color={settings?.primaryColor?.css}>
        {settings?.siteName ?? "Tessera"}
      </span>
      {#if settings?.tagline}<span class="text-xs text-slate-500">{settings.tagline}</span>{/if}
    </a>
    <nav class="flex items-center gap-5" aria-label="Main">
      <a href="/{data.locale}/blog" class={NAV_CLASS}>Blog</a>
      <a href="/{data.locale}/events" class={NAV_CLASS}>Events</a>
      {#each data.layout.pages as item (item.slug)}
        {#if item.slug && item.slug !== "home"}
          <a href="/{data.locale}/{item.slug}" class={NAV_CLASS}>{item.title}</a>
        {/if}
      {/each}
      <fieldset class="m-0 flex gap-1 border-0 p-0 text-xs">
        <legend class="sr-only">Language</legend>
        {#each LOCALES as locale (locale)}
          <a
            href="/{locale}{rest ? `/${rest}` : ''}{page.url.search}"
            aria-current={locale === data.locale ? "true" : undefined}
            class={[
              "rounded px-2 py-1 uppercase",
              locale === data.locale
                ? "bg-slate-900 text-white"
                : "text-slate-600 hover:bg-slate-100",
            ]}
          >
            {locale}
          </a>
        {/each}
      </fieldset>
    </nav>
  </div>
</header>
<main>{@render children()}</main>
<footer class="mt-24 border-t border-slate-200">
  <div
    class="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-slate-500"
  >
    <span>Content from Tessera, live: publish in the Studio and this page updates by itself.</span>
    <div class="flex items-center gap-4">
      {#each settings?.socialLinks ?? [] as href (href)}
        <a {href} class="hover:text-slate-900">{new URL(href).hostname}</a>
      {/each}
      {#if settings?.footerCta}<CtaLink cta={settings.footerCta} />{/if}
    </div>
  </div>
</footer>
