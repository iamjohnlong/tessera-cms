import { createFileRoute } from "@tanstack/solid-router";
import { TrashPage } from "~/components/trash/TrashPage";

export const Route = createFileRoute("/_authed/projects/$slug/trash")({
  ssr: false,
  component: TrashPage,
});
