import { createClient, type TesseraClient, type TypedDocument } from "@tessera-cms/client";
import { type Accessor, createEffect, createSignal } from "solid-js";

const url = import.meta.env.VITE_TESSERA_URL as string | undefined;
const token = import.meta.env.VITE_TESSERA_TOKEN as string | undefined;
if (!url || !token) {
  throw new Error("Set VITE_TESSERA_URL and VITE_TESSERA_TOKEN in examples/starter/.env.local");
}

/** One client per runtime: route loaders use it on the server and in the browser. */
const deploymentUrl = url;
const published = createClient({ url: deploymentUrl, token });

/** Clients for preview tokens, most recently used last; old ones are closed. */
const previews = new Map<string, TesseraClient>();
const MAX_PREVIEW_CLIENTS = 20;

/**
 * The client for a request: the site's published-content client, or, in preview mode, one
 * using the preview token the Studio put in the URL. Preview tokens read drafts by default, so
 * the same queries show unpublished changes. Preview reads ask for stega, so the visual editing
 * overlay can link text to its field in the Studio; the published client never does.
 */
export function tesseraFor(preview: string | undefined): TesseraClient {
  if (!preview) return published;
  let client = previews.get(preview);
  if (client) {
    previews.delete(preview);
  } else {
    client = createClient({ url: deploymentUrl, token: preview, stega: true });
    const oldest = previews.size >= MAX_PREVIEW_CLIENTS ? previews.keys().next().value : undefined;
    if (oldest !== undefined) {
      void previews.get(oldest)?.close();
      previews.delete(oldest);
    }
  }
  previews.set(preview, client);
  return client;
}

export const LOCALES = ["en", "de"] as const;
export type Locale = (typeof LOCALES)[number];

/** The fallback chain for a locale: German falls back to English. */
export const localeChain = (locale: Locale): Locale[] =>
  locale === "en" ? ["en"] : [locale, "en"];

/**
 * Loader data that keeps itself current: it starts as `initial` (rendered on the server) and,
 * once in the browser, follows a live subscription to the same query, so publishing in the
 * Studio (or saving a draft, in preview mode) updates the page without a reload. The query is a
 * typed document (`src/lib/queries.ts`), so the data and variables types come with it.
 */
export function createLive<TResult, TVariables>(
  query: TypedDocument<TResult, TVariables>,
  variables: Accessor<TVariables>,
  initial: Accessor<TResult>,
  preview: Accessor<string | undefined>,
): Accessor<TResult> {
  const [latest, setLatest] = createSignal<{ key: string; data: TResult }>();
  const keyOf = () => JSON.stringify([preview() ?? null, variables()]);
  createEffect(keyOf, (key) => {
    const [token, vars]: [string | null, TVariables] = JSON.parse(key);
    const subscription = tesseraFor(token ?? undefined).subscribe(query, vars, (data) =>
      setLatest({ key, data }),
    );
    return () => subscription.unsubscribe();
  });
  // Results for earlier variables are ignored until the new subscription answers.
  return () => {
    const live = latest();
    return live && live.key === keyOf() ? live.data : initial();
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

/** An enumeration value's apiId as words: `AlphaOne` → "Alpha One". */
export const enumLabel = (value: string) => value.replace(/(?<=[a-z0-9])(?=[A-Z])/g, " ");
