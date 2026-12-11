<script lang="ts">
import Live from "#lib/components/Live.svelte";
import { formatDate } from "#lib/site.ts";
import type { EventSummaryFragment } from "#lib/tessera.gen.ts";

let { data } = $props();
const price = (amount: number | null) =>
  amount
    ? new Intl.NumberFormat(data.locale, { style: "currency", currency: "EUR" }).format(amount)
    : "Free";
</script>

{#snippet card(event: EventSummaryFragment)}
  <article class="rounded-xl border border-slate-200 p-5">
    <p class="text-xs text-slate-500">
      {event.startsAt ? formatDate(event.startsAt, data.locale) : "Date to come"} ·
      {event.online
        ? "Online"
        : event.venue
          ? `${event.venue.latitude.toFixed(2)}, ${event.venue.longitude.toFixed(2)}`
          : "Venue to be announced"}
    </p>
    <h3 class="mt-1 text-lg font-semibold">{event.name}</h3>
    <p class="mt-2 text-sm text-slate-600">
      {price(event.ticketPrice)}{event.capacity ? ` · ${event.capacity} seats` : ""}
    </p>
    {#if event.speakers && event.speakers.length > 0}
      <p class="mt-2 text-sm text-slate-600">
        With {event.speakers.map((speaker) => speaker.name).join(", ")}
      </p>
    {/if}
    {#if event.registrationUrl}
      <a href={event.registrationUrl} class="mt-3 inline-block text-sm text-indigo-600">
        Register →
      </a>
    {/if}
  </article>
{/snippet}

<section class="mx-auto max-w-5xl px-6 py-12">
  <Live {...data.pageLive} />
  <h1 class="text-3xl font-bold">Events</h1>
  <h2 class="mt-10 text-xl font-semibold">Upcoming</h2>
  <div class="mt-4 grid gap-4 sm:grid-cols-2">
    {#each data.events.upcoming as event (event.slug)}
      {@render card(event)}
    {:else}
      <p class="text-slate-500">Nothing planned yet.</p>
    {/each}
  </div>
  <h2 class="mt-12 text-xl font-semibold">Past</h2>
  <div class="mt-4 grid gap-4 opacity-70 sm:grid-cols-2">
    {#each data.events.past as event (event.slug)}
      {@render card(event)}
    {/each}
  </div>
</section>
