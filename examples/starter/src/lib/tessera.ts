import { createClient, type Variables } from "@tessera/client";
import { type Accessor, createEffect, createSignal } from "solid-js";

const url = import.meta.env.VITE_TESSERA_URL as string | undefined;
const token = import.meta.env.VITE_TESSERA_TOKEN as string | undefined;
if (!url || !token) {
  throw new Error("Set VITE_TESSERA_URL and VITE_TESSERA_TOKEN in examples/starter/.env.local");
}

/** One client per runtime: route loaders use it on the server and in the browser. */
export const tessera = createClient({ url, token });

export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];

/**
 * Loader data that keeps itself current: it starts as `initial` (rendered on the server) and,
 * once in the browser, follows a live subscription to the same query, so publishing in the
 * Studio updates the page without a reload.
 */
export function createLive<T>(
  query: string,
  variables: Accessor<Variables>,
  initial: Accessor<T>,
): Accessor<T> {
  const [latest, setLatest] = createSignal<{ key: string; data: T }>();
  createEffect(
    () => JSON.stringify(variables()),
    (key) => {
      const subscription = tessera.subscribe<T>(query, JSON.parse(key), (data) =>
        setLatest({ key, data }),
      );
      return () => subscription.unsubscribe();
    },
  );
  // Results for earlier variables are ignored until the new subscription answers.
  return () => {
    const live = latest();
    return live && live.key === JSON.stringify(variables()) ? live.data : initial();
  };
}

/** Dates (`YYYY-MM-DD`) are calendar days, so they're formatted in UTC to keep the same day. */
export const formatDate = (value: string, locale: Locale) =>
  new Date(value).toLocaleDateString(locale, {
    year: "numeric",
    month: "long",
    day: "numeric",
    ...(value.length === 10 ? { timeZone: "UTC" } : {}),
  });
