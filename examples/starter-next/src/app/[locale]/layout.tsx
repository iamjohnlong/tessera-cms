import "../globals.css";
import { clean } from "@tessera-cms/visual-editing/stega";
import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { CtaLink } from "~/components/Blocks";
import { Live } from "~/components/Live";
import { LocaleSwitch } from "~/components/LocaleSwitch";
import { VisualEditing } from "~/components/VisualEditing";
import { LAYOUT } from "~/lib/queries";
import { LOCALES, type Locale, localeOf } from "~/lib/site";
import { localeChain, previewToken, read } from "~/lib/tessera";

// The locales are known up front, so `<html lang>` renders into the static shell.
export const generateStaticParams = () => LOCALES.map((locale) => ({ locale }));

export async function generateMetadata(props: LayoutProps<"/[locale]">): Promise<Metadata> {
  const locale = localeOf((await props.params).locale);
  if (!locale) return {};
  const { siteSettings } = await read(LAYOUT, { locales: localeChain(locale) });
  // Preview reads carry stega; the document title gets the plain text.
  const name = clean(siteSettings?.siteName) ?? "Tessera starter";
  return { title: { default: name, template: `%s · ${name}` } };
}

const NAV_CLASS = "text-sm text-slate-600 hover:text-slate-900";

export default async function LocaleLayout(props: LayoutProps<"/[locale]">) {
  const locale = localeOf((await props.params).locale);
  if (!locale) notFound();
  return (
    <html lang={locale}>
      <body className="min-h-screen bg-white font-sans text-slate-900 antialiased">
        {/* Everything that reads content streams in: it's rendered per request (lib/tessera.ts). */}
        <Suspense>
          <Chrome locale={locale}>{props.children}</Chrome>
        </Suspense>
      </body>
    </html>
  );
}

/** The header and footer from Site settings and the pages marked for navigation. */
async function Chrome(props: { locale: Locale; children: React.ReactNode }) {
  const { locale } = props;
  const variables = { locales: localeChain(locale) };
  const preview = await previewToken();
  const layout = await read(LAYOUT, variables);
  const settings = layout.siteSettings;
  return (
    <>
      <Live query={String(LAYOUT)} variables={variables} token={preview} />
      {preview && (
        <div
          role="status"
          className="flex items-center justify-center gap-3 bg-amber-100 px-4 py-2 text-sm text-amber-900"
        >
          <VisualEditing />
          <span>Preview: showing drafts, updated as they're saved. Hover text to edit it.</span>
          {/* A route handler: a plain link, so it isn't prefetched. */}
          <a href={`/api/draft/disable?to=/${locale}`} className="font-medium underline">
            Exit preview
          </a>
        </div>
      )}
      <header className="border-b border-slate-200">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-4">
          <Link href={`/${locale}`} className="flex flex-col">
            <span
              className="text-lg font-bold"
              style={{ color: settings?.primaryColor?.css ?? undefined }}
            >
              {settings?.siteName ?? "Tessera"}
            </span>
            {settings?.tagline && (
              <span className="text-xs text-slate-500">{settings.tagline}</span>
            )}
          </Link>
          <nav className="flex items-center gap-5" aria-label="Main">
            <Link href={`/${locale}/blog`} className={NAV_CLASS}>
              Blog
            </Link>
            <Link href={`/${locale}/events`} className={NAV_CLASS}>
              Events
            </Link>
            {layout.pages.map((page) =>
              page.slug && page.slug !== "home" ? (
                <Link key={page.slug} href={`/${locale}/${page.slug}`} className={NAV_CLASS}>
                  {page.title}
                </Link>
              ) : null,
            )}
            <LocaleSwitch locale={locale} />
          </nav>
        </div>
      </header>
      <main>{props.children}</main>
      <footer className="mt-24 border-t border-slate-200">
        <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-6 py-8 text-sm text-slate-500">
          <span>
            Content from Tessera, cached by tag: publish in the Studio and this page updates by
            itself.
          </span>
          <div className="flex items-center gap-4">
            {settings?.socialLinks?.map((href) => (
              <a key={href} href={href} className="hover:text-slate-900">
                {new URL(href).hostname}
              </a>
            ))}
            {settings?.footerCta && <CtaLink cta={settings.footerCta} />}
          </div>
        </div>
      </footer>
    </>
  );
}
