import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Card, EmptyState, Icon, RelativeTime } from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { For, Loading, Show } from "solid-js";
import {
  type Confirmation,
  ConfirmDialog,
  RowMenu,
  RowsSkeleton,
} from "~/components/settings/parts";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/** MCP OAuth access levels (backend lib/oauth.ts `OAUTH_SCOPES`). */
const LEVELS: Record<string, string> = {
  get "content:read"() {
    return t("common.readContent");
  },
  get "content:write"() {
    return t("common.editContent");
  },
  get "schema:write"() {
    return t("common.manageSchema");
  },
};

/** AI-04: the MCP clients this person connected through OAuth, in every project (docs/MCP.md). */
export function ConnectedApps() {
  return (
    <Card
      title={t("connectedApps.connectedAiApps")}
      description={t("connectedApps.mcpClientsYouAllowedToWork")}
      flush
    >
      <Loading fallback={<RowsSkeleton />}>
        <GrantList />
      </Loading>
    </Card>
  );
}

function GrantList() {
  const grants = useQuery(() => convexQuery(api.oauth.myGrants, {}));
  const revoke = useConvexMutation(api.oauth.revokeGrant);
  const confirm = createConfirm<Confirmation>();
  const onRevoke = async (tokenId: Id<"apiTokens">, name: string) => {
    const confirmed = await confirm({
      title: t("connectedApps.disconnect", { name }),
      description: t("connectedApps.itLosesAccessRightAwayConnecting"),
      action: t("connectedApps.disconnect2"),
    });
    if (!confirmed) return;
    try {
      await revoke({ tokenId });
      toast(t("connectedApps.disconnected"), { description: name });
    } catch (error) {
      toast(t("connectedApps.couldntDisconnectIt"), { description: toAppError(error).message });
    }
  };
  return (
    <Show
      when={grants.data.length > 0}
      fallback={
        <EmptyState
          icon="sparkles"
          title={t("connectedApps.noConnectedApps")}
          description={t("connectedApps.connectAnMcpClientClaudeCursor")}
        />
      }
    >
      <ul class="divide-y divide-line">
        <For each={grants.data}>
          {(grant) => (
            <li class="group/row flex items-center gap-3 px-5 py-3">
              <span class="flex size-8 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas">
                <Icon name="sparkles" class="size-4 text-muted" />
              </span>
              <span class="flex min-w-0 flex-1 flex-col">
                <span class="flex items-center gap-2 truncate text-sm font-medium">
                  {grant.clientName}
                  <Badge tone="info">{LEVELS[grant.scope] ?? grant.scope}</Badge>
                </span>
                <span class="text-xs text-muted">
                  <Trans
                    message="connectedApps.connected"
                    values={{
                      projectName: grant.projectName,
                      environment: grant.environment,
                      relativeTime: <RelativeTime time={grant.createdAt} />,
                    }}
                  />
                  <Show when={grant.lastUsedAt}>
                    {(time) => (
                      <>
                        <Trans
                          message="connectedApps.lastUsed"
                          values={{ relativeTime: <RelativeTime time={time()} /> }}
                        />
                      </>
                    )}
                  </Show>
                </span>
              </span>
              <RowMenu label={t("connectedApps.actionsFor", { clientName: grant.clientName })}>
                <MenuItem
                  destructive
                  data-agent-confirm=""
                  aria-label={t("connectedApps.disconnect3", { clientName: grant.clientName })}
                  onSelect={() => void onRevoke(grant.tokenId, grant.clientName)}
                >
                  <MenuItemIcon>
                    <Icon name="x" class="size-4" />
                  </MenuItemIcon>
                  {t("connectedApps.disconnect2")}
                </MenuItem>
              </RowMenu>
            </li>
          )}
        </For>
      </ul>
      <ConfirmDialog controller={confirm.controller} />
    </Show>
  );
}
