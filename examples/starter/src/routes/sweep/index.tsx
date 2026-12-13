import { createFileRoute, Link } from "@tanstack/solid-router";
import { For, Show } from "solid-js";
import { Image } from "~/components/Image";
import { SWEEPS } from "~/lib/queries";
import { createLive, enumLabel, formatDate, localeChain, tesseraFor } from "~/lib/tessera";

export const Route = createFileRoute("/sweep/")({
  loaderDeps: ({ search }) => ({ locale: search.locale, preview: search.preview }),
  loader: ({ deps }) =>
    tesseraFor(deps.preview).request(SWEEPS, { locales: localeChain(deps.locale) }),
  head: () => ({ meta: [{ title: "Field showcase" }] }),
  component: SweepIndexPage,
});

function SweepIndexPage() {
  const search = Route.useSearch();
  const sweeps = createLive(
    SWEEPS,
    () => ({ locales: localeChain(search().locale) }),
    Route.useLoaderData(),
    () => search().preview,
  );

  return (
    <section class="mx-auto max-w-5xl px-6 py-12">
      <h1 class="text-3xl font-bold">Field showcase</h1>
      <p class="mt-2 text-slate-600">
        Every Tessera field type, rendered from the <code>SweepAll</code> model.
      </p>
      <div class="mt-8 grid gap-6 sm:grid-cols-2">
        <For each={sweeps().sweepAlls} fallback={<p class="text-slate-500">No entries yet.</p>}>
          {(sweep) => (
            <article class="overflow-hidden rounded-xl border border-slate-200">
              <Show when={sweep.cover}>
                {(image) => (
                  <Image
                    image={image()}
                    sizes="(min-width: 64rem) 21rem, (min-width: 40rem) 50vw, 100vw"
                    class="aspect-[40/21] w-full object-cover"
                  />
                )}
              </Show>
              <div class="p-5">
                <div class="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                  <Show when={sweep.accent}>
                    {(accent) => (
                      <span
                        class="size-3 rounded-full ring-1 ring-black/10"
                        style={{ "background-color": accent().css }}
                      />
                    )}
                  </Show>
                  <Show when={sweep.level}>
                    {(level) => (
                      <span class="rounded-full bg-indigo-50 px-2 py-0.5 font-medium text-indigo-700">
                        {enumLabel(level())}
                      </span>
                    )}
                  </Show>
                  <Show when={sweep.featured}>
                    <span class="rounded-full bg-amber-50 px-2 py-0.5 text-amber-800">
                      Featured
                    </span>
                  </Show>
                  <Show when={sweep.startsAt}>
                    {(startsAt) => <span>{formatDate(startsAt(), search().locale)}</span>}
                  </Show>
                </div>
                <h2 class="mt-2 text-lg font-semibold">
                  <Show when={sweep.slug} fallback={sweep.title}>
                    {(slug) => (
                      <Link
                        to="/sweep/$slug"
                        params={{ slug: slug() }}
                        search={(prev) => ({ locale: prev.locale })}
                        class="hover:text-indigo-600"
                      >
                        {sweep.title}
                      </Link>
                    )}
                  </Show>
                </h2>
                <Show when={sweep.summary}>
                  <p class="mt-1 text-sm text-slate-600">{sweep.summary}</p>
                </Show>
              </div>
            </article>
          )}
        </For>
      </div>
    </section>
  );
}
