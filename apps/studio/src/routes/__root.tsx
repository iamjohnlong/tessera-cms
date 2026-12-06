/// <reference types="vite/client" />
import type { QueryClient } from "@tanstack/solid-query";
import { createRootRouteWithContext, HeadContent, Outlet, Scripts } from "@tanstack/solid-router";
import { ToastHost } from "@tessera/ui";
import type { ConvexClient } from "convex/browser";
import { NotFound } from "~/components/NotFound";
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
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "icon", href: "/favicon.ico" },
    ],
    scripts: [{ children: THEME_SCRIPT }],
  }),
  notFoundComponent: NotFound,
  component: RootComponent,
});

function RootComponent() {
  return (
    <html lang="en">
      <head>
        <HeadContent />
      </head>
      <body class="min-h-screen">
        <Outlet />
        <ToastHost />
        <Scripts />
      </body>
    </html>
  );
}
