import { createFileRoute } from "@tanstack/solid-router";
import { For, Show } from "solid-js";
import { EVENTS } from "~/lib/queries";
import { createLive, formatDate, type Locale, localeChain, tesseraFor } from "~/lib/tessera";
import type { EventSummaryFragment } from "~/lib/tessera.gen";

/** "Now", rounded to the hour so the live query's variables stay stable while the page is open. */
const currentHour = () => {
  const now = new Date();
  now.setMinutes(0, 0, 0);
  return now.toISOString();
};

export const Route = createFileRoute("/events")({
  loaderDeps: ({ search }) => ({ locale: search.locale, preview: search.preview }),
  loader: ({ deps }) =>
    tesseraFor(deps.preview).request(EVENTS, {
      now: currentHour(),
      locales: localeChain(deps.locale),
    }),
  head: () => ({ meta: [{ title: "Events" }] }),
  component: EventsPage,
});

function EventsPage() {
  const search = Route.useSearch();
  const now = currentHour();
  const events = createLive(
    EVENTS,
    () => ({ now, locales: localeChain(search().locale) }),
    Route.useLoaderData(),
    () => search().preview,
  );

  return (
    <section class="mx-auto max-w-5xl px-6 py-12">
      <h1 class="text-3xl font-bold">Events</h1>
      <h2 class="mt-10 text-xl font-semibold">Upcoming</h2>
      <div class="mt-4 grid gap-4 sm:grid-cols-2">
        <For each={events().upcoming} fallback={<p class="text-slate-500">Nothing planned yet.</p>}>
          {(event) => <EventCard event={event} locale={search().locale} />}
        </For>
      </div>
      <h2 class="mt-12 text-xl font-semibold">Past</h2>
      <div class="mt-4 grid gap-4 opacity-70 sm:grid-cols-2">
        <For each={events().past}>
          {(event) => <EventCard event={event} locale={search().locale} />}
        </For>
      </div>
    </section>
  );
}

function EventCard(props: { event: EventSummaryFragment; locale: Locale }) {
  const price = () =>
    props.event.ticketPrice
      ? new Intl.NumberFormat(props.locale, { style: "currency", currency: "EUR" }).format(
          props.event.ticketPrice,
        )
      : "Free";
  return (
    <article class="rounded-xl border border-slate-200 p-5">
      <p class="text-xs text-slate-500">
        {props.event.startsAt ? formatDate(props.event.startsAt, props.locale) : "Date to come"} ·{" "}
        {props.event.online
          ? "Online"
          : props.event.venue
            ? `${props.event.venue.latitude.toFixed(2)}, ${props.event.venue.longitude.toFixed(2)}`
            : "Venue to be announced"}
      </p>
      <h3 class="mt-1 text-lg font-semibold">{props.event.name}</h3>
      <p class="mt-2 text-sm text-slate-600">
        {price()}
        <Show when={props.event.capacity}> · {props.event.capacity} seats</Show>
      </p>
      <Show when={(props.event.speakers?.length ?? 0) > 0}>
        <p class="mt-2 text-sm text-slate-600">
          With {props.event.speakers?.map((speaker) => speaker.name).join(", ")}
        </p>
      </Show>
      <Show when={props.event.registrationUrl}>
        {(url) => (
          <a href={url()} class="mt-3 inline-block text-sm text-indigo-600">
            Register →
          </a>
        )}
      </Show>
    </article>
  );
}
