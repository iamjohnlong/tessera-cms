import { defineEnvVars } from "@sveltejs/kit/env";

/** Empty counts as unset. Reads fail with the variable's name when a required one is missing. */
const optional = (value: string | undefined) => value || undefined;

export const variables = defineEnvVars({
  TESSERA_URL: {
    schema: optional,
    description: "The deployment's HTTP actions URL (https://<deployment>.convex.site)",
  },
  TESSERA_TOKEN: {
    schema: optional,
    description: "An API token that reads published content; it stays on the server",
  },
  PUBLIC_TESSERA_LIVE_URL: {
    public: true,
    schema: optional,
    description: "For live updates: the Convex deployment URL (https://<deployment>.convex.cloud)",
  },
  PUBLIC_TESSERA_TOKEN: {
    public: true,
    schema: optional,
    description: "For live updates: a published-only token; it ships to the browser",
  },
});
