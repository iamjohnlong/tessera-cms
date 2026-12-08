import { Icon, type IconName } from "@tessera/ui";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { For, Show } from "solid-js";

/** Where the deployment serves HTTP actions; the Content API lives there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

/** Machine-readable descriptions of the Content API; each takes a token (docs/CONTENT-API.md). */
const ENDPOINTS: { path: string; label: string; icon: IconName }[] = [
  { path: "/graphql/schema.graphql", label: "GraphQL schema (SDL)", icon: "braces" },
  { path: "/rest/v1/openapi.json", label: "OpenAPI document", icon: "fileText" },
  { path: "/llms.txt", label: "llms.txt for agents", icon: "sparkles" },
  { path: "/rest/v1/changes", label: "Change feed", icon: "history" },
];

/** A menu copying the API's schema, OpenAPI, llms.txt and change feed URLs. */
export function AgentEndpointsMenu() {
  return (
    <Show when={SITE_URL}>
      {(site) => (
        <Menu>
          <MenuTrigger
            data-variant="ghost"
            data-size="sm"
            aria-label="Copy API description URLs"
            title="Copy API description URLs"
            class="h-6 w-auto shrink-0 gap-1 px-1.5 text-xs whitespace-nowrap"
          >
            <Icon name="link" class="size-3.5" />
            Endpoints
          </MenuTrigger>
          <MenuContent align="end" class="min-w-56">
            <For each={ENDPOINTS}>
              {(endpoint) => (
                <MenuItem
                  onSelect={() => {
                    void navigator.clipboard.writeText(`${site()}${endpoint.path}`);
                    toast("URL copied", { description: "Send an API token with it." });
                  }}
                >
                  <MenuItemIcon>
                    <Icon name={endpoint.icon} class="size-4" />
                  </MenuItemIcon>
                  {endpoint.label}
                </MenuItem>
              )}
            </For>
          </MenuContent>
        </Menu>
      )}
    </Show>
  );
}
