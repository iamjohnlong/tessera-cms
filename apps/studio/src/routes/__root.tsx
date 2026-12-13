/// <reference types="vite/client" />
import type { QueryClient } from "@tanstack/solid-query";
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from "@tanstack/solid-router";
import { ToastHost } from "@tessera-cms/ui";
import type { ConvexClient } from "convex/browser";
import { Show } from "solid-js";
import { BrandingSync } from "~/components/branding/BrandingSync";
import { NotFound } from "~/components/NotFound";
import { language } from "~/i18n";
import { LANGUAGE_SCRIPT } from "~/i18n/languages";
import { BRAND_SCRIPT } from "~/lib/branding";
import { THEME_SCRIPT } from "~/lib/theme";
import appCss from "~/styles/app.css?url";

export interface RouterContext {
  queryClient: QueryClient;
  convexClient: ConvexClient;
}

export const Route = createRootRouteWithContext<RouterContext>()({
  head: () => ({
    meta: [
      { charset: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "Tessera Studio" },
      // The Studio is an app, not content: keep it out of search engines (X-Robots-Tag too).
      // i18n-ignore: a robots directive, not interface text
      { name: "robots", content: "noindex, nofollow" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico" },
    ],
    // The cached Studio theme (lib/branding.ts) too, so a white-labeled Studio doesn't flash.
    scripts: [
      { children: LANGUAGE_SCRIPT },
      { children: THEME_SCRIPT },
      { children: BRAND_SCRIPT },
    ],
  }),
  notFoundComponent: NotFound,
  component: RootComponent,
});

function RootComponent() {
  return (
    // LANGUAGE_SCRIPT sets `lang` and `dir` before the first paint; English is the server's shell.
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body class="min-h-screen">
        {/* A language switch remounts the app, so every string is read again (~/i18n). */}
        <Show when={language()} keyed>
          {(_language) => (
            <>
              <Outlet />
              <ToastHost />
              <BrandingSync />
            </>
          )}
        </Show>
        <Scripts />
      </body>
    </html>
  );
}
