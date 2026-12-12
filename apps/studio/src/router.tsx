import { isServer } from "@solidjs/web";
import { QueryClient } from "@tanstack/solid-query";
import { createRouter, defaultParseSearch } from "@tanstack/solid-router";
import { setupRouterSsrQueryIntegration } from "@tanstack/solid-router-ssr-query";
import { ConvexAuthProvider, ConvexQueryClient } from "@tessera-cms/convex-solid";
import { ConvexClient } from "convex/browser";
import { NotFound } from "./components/NotFound";
import { initLanguage } from "./i18n";
import { api } from "./lib/convex";
import { routeTree } from "./routeTree.gen";

export async function getRouter() {
  // The language's messages load before anything renders, so no page flashes English.
  if (!isServer) await initLanguage();
  const convexUrl = import.meta.env.VITE_CONVEX_URL as string | undefined;
  if (!convexUrl) {
    throw new Error("VITE_CONVEX_URL is not set. Run `pnpm dev` so `convex dev` writes it.");
  }
  // The server renders only the public shell; subscriptions run in the browser.
  const convexClient = new ConvexClient(convexUrl, { disabled: isServer });
  const convexQueryClient = new ConvexQueryClient(convexClient);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        queryKeyHashFn: convexQueryClient.hashFn(),
        queryFn: convexQueryClient.queryFn(),
        staleTime: Number.POSITIVE_INFINITY,
      },
    },
  });
  convexQueryClient.connect(queryClient);

  const router = createRouter({
    routeTree,
    context: { queryClient, convexClient },
    defaultPreload: "intent",
    defaultNotFoundComponent: NotFound,
    scrollRestoration: true,
    // A repeated key (`?locale=de&locale=en`) keeps its first value. The Studio never writes
    // one, so it comes from a hand-edited link, and the routes' search schemas expect one value.
    parseSearch: (search) => {
      const unique = new URLSearchParams();
      for (const [key, value] of new URLSearchParams(search)) {
        if (!unique.has(key)) unique.set(key, value);
      }
      return defaultParseSearch(unique.toString());
    },
    Wrap: (props) => (
      <ConvexAuthProvider
        client={convexClient}
        url={convexUrl}
        api={{
          refreshSession: api.auth.refreshSession,
          signOut: api.auth.signOut,
          isAuthenticated: api.auth.isAuthenticated,
        }}
      >
        {props.children}
      </ConvexAuthProvider>
    ),
  });
  setupRouterSsrQueryIntegration({ router, queryClient });
  return router;
}

declare module "@tanstack/solid-router" {
  interface Register {
    router: Awaited<ReturnType<typeof getRouter>>;
  }
}
