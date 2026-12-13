import type { JSX } from "@solidjs/web";
import { createFileRoute, Link, notFound } from "@tanstack/solid-router";
import { RichText } from "@tessera-cms/client/solid";
import { clean } from "@tessera-cms/visual-editing/stega";
import { Marked } from "marked";
import { For, Match, Show, Switch } from "solid-js";
import { AssetFigure, Image } from "~/components/Image";
import { SWEEP } from "~/lib/queries";
import {
  createLive,
  enumLabel,
  formatDate,
  type Locale,
  localeChain,
  tesseraFor,
} from "~/lib/tessera";
import { useSourceAttributes } from "~/lib/visualEditing";

/**
 * Markdown from the CMS: any project member with edit rights writes it, so raw HTML is shown as
 * text and links or images may only use http(s), mailto or relative URLs.
 */
const markdown = new Marked({
  renderer: {
    html: ({ text }) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;"),
  },
  walkTokens: (token) => {
    if (
      (token.type === "link" || token.type === "image") &&
      !/^(https?:|mailto:|\/|#|\.)/i.test(token.href)
    ) {
      token.href = "#";
    }
  },
});

export const Route = createFileRoute("/sweep/$slug")({
  loaderDeps: ({ search }) => ({ locale: search.locale, preview: search.preview }),
  loader: async ({ params, deps }) => {
    const data = await tesseraFor(deps.preview).request(SWEEP, {
      slug: params.slug,
      locales: localeChain(deps.locale),
    });
    if (!data.sweepAll) throw notFound();
    return data;
  },
  // Preview reads carry stega; meta tags get the plain text.
  head: ({ loaderData }) => {
    const sweep = clean(loaderData?.sweepAll);
    return {
      meta: [
        { title: sweep?.title ?? "Field showcase" },
        { name: "description", content: sweep?.summary ?? "" },
      ],
    };
  },
  component: SweepPage,
});

/** Date-times in UTC, so the server and the browser render the same text. */
const formatDateTime = (value: string, locale: Locale) =>
  `${new Date(value).toLocaleString(locale, {
    dateStyle: "full",
    timeStyle: "short",
    timeZone: "UTC",
  })} UTC`;

const BADGE = "rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-medium text-indigo-700";
const LINK = "text-indigo-600 hover:underline";

function SweepPage() {
  const params = Route.useParams();
  const search = Route.useSearch();
  const data = createLive(
    SWEEP,
    () => ({ slug: params().slug, locales: localeChain(search().locale) }),
    Route.useLoaderData(),
    () => search().preview,
  );
  const source = useSourceAttributes();
  const locale = () => search().locale;

  /** One labelled field; in preview mode it's marked, so a click opens that field in the Studio. */
  const Field = (props: { label: string; field: string; children: JSX.Element }) => (
    <div {...source({ field: props.field })} class="border-t border-slate-100 py-4">
      <dt class="text-xs font-medium tracking-wide text-slate-500 uppercase">{props.label}</dt>
      <dd class="mt-1.5">{props.children}</dd>
    </div>
  );
  const Empty = () => <span class="text-slate-400">—</span>;
  const SweepLinks = (props: {
    entries: { title: string | null; slug: string | null }[] | null;
  }) => (
    <Show when={(props.entries?.length ?? 0) > 0} fallback={<Empty />}>
      <ul class="flex flex-wrap gap-3">
        <For each={props.entries}>
          {(entry) => (
            <li>
              <Show when={entry.slug} fallback={entry.title}>
                {(slug) => (
                  <Link
                    to="/sweep/$slug"
                    params={{ slug: slug() }}
                    search={(prev) => ({ locale: prev.locale })}
                    class={LINK}
                  >
                    {entry.title}
                  </Link>
                )}
              </Show>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );

  return (
    <Show
      when={data().sweepAll}
      fallback={<p class="px-6 py-24 text-center text-slate-500">This entry was unpublished.</p>}
    >
      {(sweep) => (
        <article
          {...source({ entry: sweep().id, model: "SweepAll" })}
          class="mx-auto max-w-3xl px-6 py-12"
        >
          <Link
            to="/sweep"
            search={(prev) => ({ locale: prev.locale })}
            class="text-sm text-indigo-600"
          >
            ← Field showcase
          </Link>
          <h1 class="mt-6 text-4xl font-bold tracking-tight">{sweep().title}</h1>
          <Show when={sweep().summary}>
            <p class="mt-4 text-lg text-slate-600">{sweep().summary}</p>
          </Show>
          <Show when={locale() !== "en" && !sweep().localizations.includes(locale())}>
            <p class="mt-4 rounded-md bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Not translated yet: showing the English version.
            </p>
          </Show>
          <Show when={sweep().cover}>
            {(image) => (
              <Image
                image={image()}
                eager
                sizes="(min-width: 48rem) 45rem, 100vw"
                class="mt-6 aspect-[40/21] w-full rounded-xl object-cover"
                attrs={source({ field: "cover" })}
              />
            )}
          </Show>

          <h2 class="mt-10 text-xl font-semibold">Rich text</h2>
          {/* Rich text with its embeds (docs/RICH-TEXT.md): assets render as figures, Author
              entries and Sweep Block components with the renderers below. */}
          <div {...source({ field: "content" })}>
            <RichText
              class="prose-body mt-4"
              content={sweep().content}
              renderers={{
                asset: AssetFigure,
                entry: (props) => (
                  <aside class="my-6 rounded-xl border border-slate-200 p-4">
                    <strong>{props.entry.name}</strong>
                    <Show when={props.entry.bio}>
                      <p class="mt-1 text-sm text-slate-600">
                        {props.entry.bio?.replace(/\*\*/g, "")}
                      </p>
                    </Show>
                  </aside>
                ),
                components: {
                  SweepBlock: (props) => (
                    <Show
                      when={!props.inline}
                      fallback={
                        <span
                          class="rounded bg-emerald-50 px-1.5 py-0.5 text-sm font-medium text-emerald-800"
                          title={props.item.body ?? undefined}
                        >
                          {props.item.heading}
                        </span>
                      }
                    >
                      <aside class="my-6 rounded-xl border-l-4 border-emerald-500 bg-emerald-50 px-5 py-4">
                        <p class="m-0 font-semibold text-emerald-900">{props.item.heading}</p>
                        <Show when={props.item.body}>
                          <p class="m-0 mt-1 text-sm text-emerald-800">{props.item.body}</p>
                        </Show>
                      </aside>
                    </Show>
                  ),
                },
              }}
            />
          </div>

          <h2 class="mt-10 text-xl font-semibold">Fields</h2>
          <dl class="mt-4">
            <Field label="Notes (markdown)" field="notes">
              <Show when={sweep().notes} fallback={<Empty />}>
                {/* Markdown from the CMS, rendered by `markdown` above. */}
                {(notes) => (
                  <div class="prose-body" innerHTML={markdown.parse(notes(), { async: false })} />
                )}
              </Show>
            </Field>
            <Field label="Slug" field="slug">
              <code class="text-sm">{sweep().slug ?? "—"}</code>
            </Field>
            <Field label="Count" field="count">
              <Show when={sweep().count !== null} fallback={<Empty />}>
                <span class="text-2xl font-semibold tabular-nums">
                  {sweep().count?.toLocaleString(locale())}
                </span>
              </Show>
            </Field>
            <Field label="Price" field="price">
              <Show when={sweep().price} fallback={<Empty />}>
                {(price) => (
                  <span class="text-2xl font-semibold tabular-nums">
                    {new Intl.NumberFormat(locale(), { style: "currency", currency: "EUR" }).format(
                      price(),
                    )}
                  </span>
                )}
              </Show>
            </Field>
            <Field label="Featured" field="featured">
              <span
                class={`rounded-full px-2 py-0.5 text-xs font-medium ${
                  sweep().featured
                    ? "bg-emerald-50 text-emerald-700"
                    : "bg-slate-100 text-slate-600"
                }`}
              >
                {sweep().featured ? "Yes" : "No"}
              </span>
            </Field>
            <Field label="Event day" field="eventDay">
              <Show when={sweep().eventDay} fallback={<Empty />}>
                {(day) => <time datetime={day()}>{formatDate(day(), locale())}</time>}
              </Show>
            </Field>
            <Field label="Starts at" field="startsAt">
              <Show when={sweep().startsAt} fallback={<Empty />}>
                {(startsAt) => (
                  <time datetime={startsAt()}>{formatDateTime(startsAt(), locale())}</time>
                )}
              </Show>
            </Field>
            <Field label="Accent" field="accent">
              <Show when={sweep().accent} fallback={<Empty />}>
                {(accent) => (
                  <span class="inline-flex items-center gap-2">
                    <span
                      class="size-8 rounded-md ring-1 ring-black/10"
                      style={{ "background-color": accent().css }}
                    />
                    <code class="text-sm">{accent().hex}</code>
                  </span>
                )}
              </Show>
            </Field>
            <Field label="Place" field="place">
              <Show when={sweep().place} fallback={<Empty />}>
                {(place) => (
                  <span class="flex flex-wrap items-center gap-3">
                    <span class="tabular-nums">
                      {place().latitude.toFixed(5)}, {place().longitude.toFixed(5)}
                    </span>
                    <a
                      href={`https://www.openstreetmap.org/?mlat=${place().latitude}&mlon=${place().longitude}#map=15/${place().latitude}/${place().longitude}`}
                      class={LINK}
                    >
                      Open map →
                    </a>
                  </span>
                )}
              </Show>
            </Field>
            <Field label="Contact" field="contact">
              <Show when={sweep().contact} fallback={<Empty />}>
                {(email) => (
                  <a href={`mailto:${email()}`} class={LINK}>
                    {email()}
                  </a>
                )}
              </Show>
            </Field>
            <Field label="Website" field="website">
              <Show when={sweep().website} fallback={<Empty />}>
                {(website) => (
                  <a href={website()} class={LINK}>
                    {website()}
                  </a>
                )}
              </Show>
            </Field>
            <Field label="Meta (JSON)" field="meta">
              <Show when={sweep().meta !== null} fallback={<Empty />}>
                <pre class="overflow-x-auto rounded-lg bg-slate-50 p-4 text-sm">
                  {JSON.stringify(sweep().meta, null, 2)}
                </pre>
              </Show>
            </Field>
            <Field label="Snippet (code)" field="snippet">
              <Show when={sweep().snippet} fallback={<Empty />}>
                {(snippet) => (
                  <pre class="overflow-x-auto rounded-lg bg-slate-900 p-4 text-sm text-slate-100">
                    <code>{snippet()}</code>
                  </pre>
                )}
              </Show>
            </Field>
            <Field label="Level" field="level">
              <Show when={sweep().level} fallback={<Empty />}>
                {(level) => <span class={BADGE}>{enumLabel(level())}</span>}
              </Show>
            </Field>
            <Field label="Levels" field="levels">
              <Show when={(sweep().levels?.length ?? 0) > 0} fallback={<Empty />}>
                <span class="flex flex-wrap gap-2">
                  <For each={sweep().levels}>
                    {(level) => <span class={BADGE}>{enumLabel(level)}</span>}
                  </For>
                </span>
              </Show>
            </Field>
            <Field label="Author" field="author">
              <Show when={sweep().author} fallback={<Empty />}>
                {(author) => (
                  <span class="flex items-center gap-3">
                    <span
                      class="flex size-9 shrink-0 items-center justify-center rounded-full font-bold text-white"
                      style={{ "background-color": author().avatarColor?.css ?? "#64748b" }}
                    >
                      {author().name?.charAt(0)}
                    </span>
                    <Show when={author().website} fallback={<span>{author().name}</span>}>
                      {(website) => (
                        <a href={website()} class={LINK}>
                          {author().name}
                        </a>
                      )}
                    </Show>
                  </span>
                )}
              </Show>
            </Field>
            <Field label="Related" field="related">
              <SweepLinks entries={sweep().related} />
            </Field>
            <Field label="Related from (two-way)" field="sweepAllsRelatedFrom">
              <SweepLinks entries={sweep().sweepAllsRelatedFrom} />
            </Field>
            <Field label="Block" field="block">
              <Show when={sweep().block} fallback={<Empty />}>
                {(block) => (
                  <section class="rounded-xl border-l-4 border-emerald-500 bg-emerald-50 px-5 py-4">
                    <p class="font-semibold text-emerald-900">{block().heading}</p>
                    <Show when={block().body}>
                      <p class="mt-1 text-sm text-emerald-800">{block().body}</p>
                    </Show>
                  </section>
                )}
              </Show>
            </Field>
            <Field label="Blocks" field="blocks">
              <Show when={(sweep().blocks?.length ?? 0) > 0} fallback={<Empty />}>
                <div class="flex flex-col gap-3">
                  <For each={sweep().blocks}>
                    {(block, index) => (
                      <div
                        {...source({ block: `blocks[${index()}]`, blockType: block.__typename })}
                      >
                        <Switch>
                          <Match when={block.__typename === "SweepBlock" && block}>
                            {(item) => (
                              <section class="rounded-xl border border-slate-200 px-5 py-4">
                                <p class="font-semibold">{item().heading}</p>
                                <Show when={item().body}>
                                  <p class="mt-1 text-sm text-slate-600">{item().body}</p>
                                </Show>
                              </section>
                            )}
                          </Match>
                          <Match when={block.__typename === "Callout" && block}>
                            {(callout) => (
                              <aside class="rounded-xl border-l-4 border-indigo-500 bg-indigo-50 px-5 py-4">
                                <p class="font-semibold text-indigo-900">{callout().title}</p>
                                <Show when={callout().body}>
                                  <p class="mt-1 text-sm text-indigo-800">{callout().body}</p>
                                </Show>
                              </aside>
                            )}
                          </Match>
                        </Switch>
                      </div>
                    )}
                  </For>
                </div>
              </Show>
            </Field>
          </dl>
        </article>
      )}
    </Show>
  );
}
