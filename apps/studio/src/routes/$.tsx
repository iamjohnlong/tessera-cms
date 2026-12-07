import { createFileRoute } from "@tanstack/solid-router";
import { NotFound } from "~/components/NotFound";

// Catch-all for URLs no route matches. The root's notFoundComponent covers this when the server
// renders the page, but the static build (STUDIO_STATIC, docs/DEPLOY.md) hydrates a shell
// prerendered for "/", which leaves an unmatched URL blank; a real route renders in the browser.
export const Route = createFileRoute("/$")({
  ssr: false,
  component: NotFound,
});
