<script setup lang="ts">
import { formatDate } from "#shared/site";

const locale = useLocale();
// "Now", rounded to the hour, so the query's variables stay stable while the page is open. Kept
// in the page's state: the browser asks for the same hour the server rendered.
const now = useState("events-now", () => {
  const date = new Date();
  date.setMinutes(0, 0, 0);
  return date.toISOString();
});
const { data: events } = await useContent("events", () => ({
  now: now.value,
  locales: localeChain(locale.value),
}));
useSeoMeta({ title: "Events" });
const groups = computed(() => [
  { title: "Upcoming", items: events.value?.upcoming ?? [], empty: "Nothing planned yet." },
  { title: "Past", items: events.value?.past ?? [], empty: "" },
]);
const price = (amount: number | null) =>
  amount
    ? new Intl.NumberFormat(locale.value, { style: "currency", currency: "EUR" }).format(amount)
    : "Free";
</script>

<template>
  <section class="mx-auto max-w-5xl px-6 py-12">
    <h1 class="text-3xl font-bold">Events</h1>
    <template v-for="group in groups" :key="group.title">
      <h2 class="mt-10 text-xl font-semibold">{{ group.title }}</h2>
      <div :class="['mt-4 grid gap-4 sm:grid-cols-2', group.title === 'Past' && 'opacity-70']">
        <p v-if="group.items.length === 0 && group.empty" class="text-slate-500">
          {{ group.empty }}
        </p>
        <article
          v-for="event in group.items"
          :key="event.slug ?? ''"
          class="rounded-xl border border-slate-200 p-5"
        >
          <p class="text-xs text-slate-500">
            {{ event.startsAt ? formatDate(event.startsAt, locale) : "Date to come" }} ·
            {{
              event.online
                ? "Online"
                : event.venue
                  ? `${event.venue.latitude.toFixed(2)}, ${event.venue.longitude.toFixed(2)}`
                  : "Venue to be announced"
            }}
          </p>
          <h3 class="mt-1 text-lg font-semibold">{{ event.name }}</h3>
          <p class="mt-2 text-sm text-slate-600">
            {{ price(event.ticketPrice) }}{{ event.capacity ? ` · ${event.capacity} seats` : "" }}
          </p>
          <p v-if="event.speakers && event.speakers.length > 0" class="mt-2 text-sm text-slate-600">
            With {{ event.speakers.map((speaker) => speaker.name).join(", ") }}
          </p>
          <a
            v-if="event.registrationUrl"
            :href="event.registrationUrl"
            class="mt-3 inline-block text-sm text-indigo-600"
          >
            Register →
          </a>
        </article>
      </div>
    </template>
  </section>
</template>
