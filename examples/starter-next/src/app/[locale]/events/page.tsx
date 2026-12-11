import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { connection } from "next/server";
import { Live } from "~/components/Live";
import { EVENTS } from "~/lib/queries";
import { formatDate, type Locale, localeOf } from "~/lib/site";
import { localeChain, previewToken, read } from "~/lib/tessera";
import type { EventSummaryFragment } from "~/lib/tessera.gen";

export const metadata: Metadata = { title: "Events" };

export default async function EventsPage(props: PageProps<"/[locale]/events">) {
  const locale = localeOf((await props.params).locale);
  if (!locale) notFound();
  const token = await previewToken();
  // The current time is a request-time value: nothing before this line may be prerendered.
  await connection();
  // "Now", rounded to the hour: one cached copy (and one live query) per hour.
  const now = new Date();
  now.setMinutes(0, 0, 0);
  const variables = { now: now.toISOString(), locales: localeChain(locale) };
  const events = await read(EVENTS, variables);
  return (
    <section className="mx-auto max-w-5xl px-6 py-12">
      <Live query={String(EVENTS)} variables={variables} token={token} />
      <h1 className="text-3xl font-bold">Events</h1>
      <h2 className="mt-10 text-xl font-semibold">Upcoming</h2>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {events.upcoming.length === 0 && <p className="text-slate-500">Nothing planned yet.</p>}
        {events.upcoming.map((event) => (
          <EventCard key={event.slug} event={event} locale={locale} />
        ))}
      </div>
      <h2 className="mt-12 text-xl font-semibold">Past</h2>
      <div className="mt-4 grid gap-4 opacity-70 sm:grid-cols-2">
        {events.past.map((event) => (
          <EventCard key={event.slug} event={event} locale={locale} />
        ))}
      </div>
    </section>
  );
}

function EventCard({ event, locale }: { event: EventSummaryFragment; locale: Locale }) {
  const price = event.ticketPrice
    ? new Intl.NumberFormat(locale, { style: "currency", currency: "EUR" }).format(
        event.ticketPrice,
      )
    : "Free";
  const speakers = event.speakers ?? [];
  return (
    <article className="rounded-xl border border-slate-200 p-5">
      <p className="text-xs text-slate-500">
        {event.startsAt ? formatDate(event.startsAt, locale) : "Date to come"} ·{" "}
        {event.online
          ? "Online"
          : event.venue
            ? `${event.venue.latitude.toFixed(2)}, ${event.venue.longitude.toFixed(2)}`
            : "Venue to be announced"}
      </p>
      <h3 className="mt-1 text-lg font-semibold">{event.name}</h3>
      <p className="mt-2 text-sm text-slate-600">
        {price}
        {event.capacity ? ` · ${event.capacity} seats` : ""}
      </p>
      {speakers.length > 0 && (
        <p className="mt-2 text-sm text-slate-600">
          With {speakers.map((speaker) => speaker.name).join(", ")}
        </p>
      )}
      {event.registrationUrl && (
        <a href={event.registrationUrl} className="mt-3 inline-block text-sm text-indigo-600">
          Register →
        </a>
      )}
    </article>
  );
}
