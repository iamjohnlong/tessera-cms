<script setup lang="ts">
import { RichText } from "@tessera-cms/client/vue";
import { clean } from "@tessera-cms/visual-editing/stega";
import { formatDate } from "#shared/site";
import RichTextCallout from "~/components/RichTextCallout.vue";
import RichTextEntry from "~/components/RichTextEntry.vue";

const route = useRoute();
const locale = useLocale();
const source = useSource();
const { data } = await useContent("post", () => ({
  slug: String(route.params.slug),
  locales: localeChain(locale.value),
}));
const post = computed(() => data.value?.post);
if (!post.value) throw createError({ statusCode: 404, statusMessage: "Not found" });
// Preview reads carry stega; meta tags get the plain text.
useSeoMeta({
  title: () => clean(post.value?.seo?.metaTitle ?? post.value?.title) ?? "Post",
  description: () => clean(post.value?.seo?.metaDescription ?? post.value?.excerpt) ?? "",
});
/** `new` isn't available in templates. */
const hostname = (href: string) => new URL(href).hostname;
</script>

<template>
  <article
    v-if="post"
    v-bind="source({ entry: post.id, model: 'Post' })"
    class="mx-auto max-w-3xl px-6 py-12"
  >
    <NuxtLink :to="`/${locale}/blog`" class="text-sm text-indigo-600">← Blog</NuxtLink>
    <div class="mt-6 flex flex-wrap items-center gap-2 text-xs text-slate-500">
      <span
        v-if="post.category"
        class="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700"
      >
        {{ post.category }}
      </span>
      <span v-if="post.difficulty" class="rounded-full bg-slate-100 px-2 py-0.5">
        {{ post.difficulty }}
      </span>
      <span v-if="post.publishedOn">{{ formatDate(post.publishedOn, locale) }}</span>
      <span v-if="post.readingMinutes">· {{ post.readingMinutes }} min read</span>
      <span v-if="post.rating !== null">· ★ {{ post.rating.toFixed(1) }}</span>
    </div>
    <h1 class="mt-3 text-4xl font-bold tracking-tight">{{ post.title }}</h1>
    <CoverImage
      v-if="post.coverImage"
      :image="post.coverImage"
      eager
      class="mt-6 aspect-[40/21] rounded-xl"
      :attrs="source({ field: 'coverImage' })"
    />
    <p v-if="post.excerpt" class="mt-4 text-lg text-slate-600">{{ post.excerpt }}</p>
    <p
      v-if="locale !== 'en' && !post.localizations.includes(locale)"
      class="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800"
    >
      Not translated yet: showing the English version.
    </p>
    <!-- Rich text with its embeds (docs/RICH-TEXT.md): assets render as figures, Author entries
         and Callout components with the components named here. -->
    <RichText
      class="prose-body mt-8"
      :content="post.body"
      :renderers="{ entry: RichTextEntry, components: { Callout: RichTextCallout } }"
    />
    <div class="mt-8 flex flex-wrap gap-2 text-xs">
      <span
        v-for="platform in post.platforms ?? []"
        :key="platform"
        class="rounded bg-slate-100 px-2 py-1"
      >
        {{ platform }}
      </span>
      <span v-for="tag in post.tags ?? []" :key="tag" class="text-slate-500">#{{ tag }}</span>
    </div>
    <aside
      v-if="post.author"
      class="mt-12 flex items-start gap-4 rounded-xl border border-slate-200 p-5"
    >
      <div
        class="flex size-12 shrink-0 items-center justify-center rounded-full text-lg font-bold text-white"
        :style="{ backgroundColor: post.author.avatarColor?.css ?? '#64748b' }"
      >
        {{ post.author.name?.charAt(0) }}
      </div>
      <div>
        <p class="font-semibold">{{ post.author.name }}</p>
        <p v-if="post.author.bio" class="mt-1 text-sm text-slate-600">
          {{ post.author.bio.replace(/\*\*/g, "") }}
        </p>
        <a
          v-if="post.author.website"
          :href="post.author.website"
          class="mt-1 inline-block text-sm text-indigo-600"
        >
          {{ hostname(post.author.website) }}
        </a>
      </div>
    </aside>
    <section v-if="post.relatedPosts && post.relatedPosts.length > 0" class="mt-12">
      <h2 class="text-lg font-semibold">Related</h2>
      <ul class="mt-3 list-disc pl-5">
        <template v-for="related in post.relatedPosts" :key="related.slug ?? ''">
          <li v-if="related.slug">
            <NuxtLink
              :to="`/${locale}/blog/${related.slug}`"
              class="text-indigo-600 hover:underline"
            >
              {{ related.title }}
            </NuxtLink>
          </li>
        </template>
      </ul>
    </section>
  </article>
</template>
