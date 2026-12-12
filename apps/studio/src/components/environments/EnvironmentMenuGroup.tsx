import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { Badge, Icon } from "@tessera-cms/ui";
import { MenuGroup, MenuGroupLabel, MenuItem } from "@ui-sdk/solid/menu";
import { For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/** Menu values of environment items: the prefix, then the environment's apiId. */
export const ENVIRONMENT_ITEM_PREFIX = "env:";

/** The project switcher's environments, with their aliases; choosing one sets `?env=`. */
export function EnvironmentMenuGroup() {
  const workspace = useWorkspace();
  const overview = useQuery(() =>
    convexQuery(api.environments.overview, { projectId: workspace().project._id }),
  );
  return (
    <MenuGroup>
      <MenuGroupLabel>{t("common.environments")}</MenuGroupLabel>
      <Loading>
        <For each={overview.data?.environments}>
          {(environment) => (
            <MenuItem value={`${ENVIRONMENT_ITEM_PREFIX}${environment.apiId}`}>
              <Icon name="gitBranch" class="size-4 text-muted" />
              <span class="flex-1 truncate">{environment.displayName}</span>
              <For each={environment.aliases}>{(alias) => <Badge tone="info">{alias}</Badge>}</For>
              <Show when={environment._id === workspace().environment._id}>
                <Icon name="check" label={t("environmentMenuGroup.currentEnvironment")} />
              </Show>
            </MenuItem>
          )}
        </For>
      </Loading>
    </MenuGroup>
  );
}
