import { createFileRoute, redirect } from "@tanstack/solid-router";

export const Route = createFileRoute("/_authed/")({
  ssr: false,
  beforeLoad: () => {
    throw redirect({ to: "/projects" });
  },
});
