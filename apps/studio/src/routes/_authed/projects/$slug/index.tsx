import { createFileRoute, redirect } from "@tanstack/solid-router";

export const Route = createFileRoute("/_authed/projects/$slug/")({
  ssr: false,
  beforeLoad: ({ params, search }) => {
    throw redirect({ to: "/projects/$slug/schema", params, search });
  },
});
