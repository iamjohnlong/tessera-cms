import { configureUi } from "@tessera-cms/ui";
import { createSignal } from "solid-js";
import { formatMessage, type MessageValue } from "./format";
import {
  intlLocale,
  isLanguageCode,
  LANGUAGE_KEY,
  LANGUAGES,
  type LanguageChoice,
  type LanguageCode,
  matchLanguage,
} from "./languages";
import { en, type MessageKey, type Messages } from "./locales/en";

/**
 * The Studio's interface language (ED-14, docs/STUDIO-I18N.md).
 *
 * `t("key", values)` returns the active language's message, or the English one where the
 * language has none. It is a plain function, not a signal read, so it works anywhere a function
 * runs: JSX, handlers, component bodies. It must not run at module scope, which is evaluated
 * before the language loads: module constants hold their text behind a getter or a function.
 *
 * Switching the language remounts the app (`language()` keys the root route's content), so
 * every string is read again; nothing subscribes to the language one string at a time.
 *
 * The choice is remembered per browser (`LANGUAGE_SCRIPT` sets `<html lang dir>` before the
 * first paint, and `initLanguage` loads the bundle before the app renders) and saved with the
 * user (`LanguageSync`), so it follows them to another browser.
 */

export type { LanguageChoice, LanguageCode, MessageKey, Messages };
export { LANGUAGES };

type Loaded = { default: Partial<Messages> };

const BUNDLES: Record<Exclude<LanguageCode, "en">, () => Promise<Loaded>> = {
  // Dynamic imports: the language is chosen at runtime, and only its bundle is downloaded.
  de: () => import("./locales/de"),
  es: () => import("./locales/es"),
  ar: () => import("./locales/ar"),
};

interface Active {
  language: LanguageCode;
  /** The `Intl` locale for dates, numbers and lists, e.g. `de-AT`. */
  intl: string;
  messages: Partial<Messages>;
}

let active: Active = { language: "en", intl: "en-US", messages: en };
const [language, setActiveLanguage] = createSignal<LanguageCode>("en");

/** The active interface language. The one reactive read: the root route remounts on it. */
export { language };
/** The active language where nothing should subscribe to it (handlers, plain functions). */
export const currentLanguage = () => active.language;
/** The active `Intl` locale. */
export const locale = () => active.intl;

/** The active language's message for `key`, with `values` filled in. */
export function t(key: MessageKey, values?: Record<string, MessageValue>): string {
  return formatMessage(active.messages[key] ?? en[key], active.intl, values);
}

/** The message source for `key` in the active language (for `Trans`). */
export const messageSource = (key: MessageKey) => active.messages[key] ?? en[key];

/**
 * A message whose key is built at runtime (`error.${code}`, an audit action's name): the
 * message when there is one, else `fallback`. The key test counts every key starting with a
 * prefix written as `tDynamic("prefix.", …)` as used.
 */
export function tDynamic(
  prefix: string,
  id: string,
  fallback: string,
  values?: Record<string, MessageValue>,
): string {
  const key = `${prefix}${id}`;
  return Object.hasOwn(en, key) ? t(key as MessageKey, values) : fallback;
}

/** The saved choice of this browser. */
export function storedLanguage(): LanguageChoice {
  const stored = localStorage.getItem(LANGUAGE_KEY);
  return isLanguageCode(stored) ? stored : "system";
}

let request = 0;

async function activate(choice: LanguageChoice) {
  const mine = ++request;
  const preferred: readonly string[] = navigator.languages ?? [navigator.language];
  const code = choice === "system" ? matchLanguage(preferred) : choice;
  const messages = code === "en" ? en : (await BUNDLES[code]()).default;
  // A later choice won while this bundle loaded.
  if (mine !== request) return;
  const intl = intlLocale(code, preferred);
  active = { language: code, intl, messages };
  document.documentElement.lang = code;
  document.documentElement.dir = LANGUAGES[code].dir;
  const message = (key: MessageKey) => messages[key] ?? en[key];
  configureUi({
    locale: intl,
    strings: {
      cancel: message("common.cancel"),
      dismiss: message("ui.dismiss"),
      showPassword: message("ui.showPassword"),
      decrease: message("ui.decrease"),
      increase: message("ui.increase"),
      choose: message("ui.choose"),
      chooseLabel: message("ui.chooseLabel"),
      toggleSidebar: message("ui.toggleSidebar"),
      justNow: message("ui.justNow"),
      statusPublished: message("ui.statusPublished"),
      statusChanged: message("ui.statusChanged"),
      statusDraft: message("ui.statusDraft"),
      statusScheduled: message("ui.statusScheduled"),
    },
  });
  setActiveLanguage(code);
}

/** Loads the saved (or the browser's) language. The router waits for it before rendering. */
export function initLanguage(): Promise<void> {
  // A bundle that fails to load leaves the Studio in English rather than blank.
  return activate(storedLanguage()).catch(() => undefined);
}

/** Switches the interface language and remembers the choice in this browser. */
export function setLanguage(choice: LanguageChoice): Promise<void> {
  if (choice === "system") localStorage.removeItem(LANGUAGE_KEY);
  else localStorage.setItem(LANGUAGE_KEY, choice);
  return activate(choice);
}

// Dates, numbers and lists in the active locale. Formatters are cached per locale and options.

const formatters = new Map<string, unknown>();

function cached<T>(kind: string, options: object | undefined, make: (intl: string) => T): T {
  const intl = active.intl;
  const key = `${kind}|${intl}|${options ? JSON.stringify(options) : ""}`;
  let formatter = formatters.get(key) as T | undefined;
  if (!formatter) {
    formatter = make(intl);
    formatters.set(key, formatter);
  }
  return formatter;
}

export const dateFormatter = (options?: Intl.DateTimeFormatOptions) =>
  cached("date", options, (intl) => new Intl.DateTimeFormat(intl, options));

const DATE_TIME: Intl.DateTimeFormatOptions = { dateStyle: "medium", timeStyle: "short" };
const DATE_ONLY: Intl.DateTimeFormatOptions = { dateStyle: "medium" };
const TIME_ONLY: Intl.DateTimeFormatOptions = { timeStyle: "short" };

/** "9 Dec 2026, 14:05" in the active locale; pass options for another shape. */
export const formatDateTime = (value: number | Date, options = DATE_TIME) =>
  dateFormatter(options).format(value);
export const formatDate = (value: number | Date, options = DATE_ONLY) =>
  dateFormatter(options).format(value);
export const formatTime = (value: number | Date, options = TIME_ONLY) =>
  dateFormatter(options).format(value);

export const formatNumber = (value: number, options?: Intl.NumberFormatOptions) =>
  cached("number", options, (intl) => new Intl.NumberFormat(intl, options)).format(value);

/** "A, B and C" (or "A, B or C" with `type: "disjunction"`). */
export const formatList = (items: readonly string[], options?: Intl.ListFormatOptions) =>
  cached("list", options, (intl) => new Intl.ListFormat(intl, options)).format(items);

/** "in 3 days", "2 hours ago". */
export const formatRelative = (
  amount: number,
  unit: Intl.RelativeTimeFormatUnit,
  options: Intl.RelativeTimeFormatOptions = { numeric: "auto" },
) =>
  cached("relative", options, (intl) => new Intl.RelativeTimeFormat(intl, options)).format(
    amount,
    unit,
  );

/** A language's name in the active language ("German", "Deutsch", "الألمانية"). */
export function languageName(code: string): string {
  try {
    const names = cached(
      "names",
      undefined,
      (intl) => new Intl.DisplayNames(intl, { type: "language" }),
    );
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}
