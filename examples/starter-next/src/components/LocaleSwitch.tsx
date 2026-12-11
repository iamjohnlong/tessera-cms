"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { LOCALES, type Locale } from "~/lib/site";

/** Links to the same page in each language. */
export function LocaleSwitch(props: { locale: Locale }) {
  const rest = usePathname().split("/").slice(2).join("/");
  const search = useSearchParams().toString();
  return (
    <fieldset className="m-0 flex gap-1 border-0 p-0 text-xs">
      <legend className="sr-only">Language</legend>
      {LOCALES.map((locale) => (
        <Link
          key={locale}
          href={`/${locale}${rest ? `/${rest}` : ""}${search ? `?${search}` : ""}`}
          aria-current={props.locale === locale ? "true" : undefined}
          className={`rounded px-2 py-1 uppercase ${
            props.locale === locale
              ? "bg-slate-900 text-white"
              : "text-slate-600 hover:bg-slate-100"
          }`}
        >
          {locale}
        </Link>
      ))}
    </fieldset>
  );
}
