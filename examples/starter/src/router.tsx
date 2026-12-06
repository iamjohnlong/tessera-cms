import { createRouter } from "@tanstack/solid-router";
import { routeTree } from "./routeTree.gen";

export function getRouter() {
  return createRouter({
    routeTree,
    defaultPreload: "intent",
    scrollRestoration: true,
    defaultNotFoundComponent: () => (
      <main class="mx-auto max-w-3xl px-6 py-24 text-center">
        <h1 class="text-2xl font-semibold">Not found</h1>
        <p class="mt-2 text-slate-600">There's nothing at this address.</p>
      </main>
    ),
  });
}

declare module "@tanstack/solid-router" {
  interface Register {
    router: ReturnType<typeof getRouter>;
  }
}
