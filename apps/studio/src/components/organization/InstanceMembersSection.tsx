import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Avatar, Badge, Card, EmptyState, Icon, RelativeTime, tableClasses } from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { For, Loading, Show } from "solid-js";
import {
  type Confirmation,
  ConfirmDialog,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
} from "~/components/settings/parts";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

const ROLE_LABELS: Record<string, string> = {
  get owner() {
    return t("common.owner");
  },
  get admin() {
    return t("common.admin");
  },
  get member() {
    return t("common.member");
  },
};

/** Everyone in the install: role, how they sign in, last sign-in; deactivate or reactivate. */
export function InstanceMembersSection() {
  return (
    <SettingsSection
      id="members"
      title={t("common.members")}
      description={t("instanceMembersSection.everyoneWhoHasJoinedThisTessera")}
    >
      <Card flush>
        <Loading fallback={<RowsSkeleton rows={4} />}>
          <MembersTable />
        </Loading>
      </Card>
    </SettingsSection>
  );
}

function MembersTable() {
  const data = useQuery(() => convexQuery(api.organization.members, {}));
  const deactivate = useConvexMutation(api.organization.deactivate);
  const reactivate = useConvexMutation(api.organization.reactivate);
  const confirm = createConfirm<Confirmation>();

  const onDeactivate = async (userId: string, name: string) => {
    const confirmed = await confirm({
      title: t("instanceMembersSection.deactivate", { name }),
      description: t("instanceMembersSection.theyAreSignedOutEverywhereCant"),
      action: t("instanceMembersSection.deactivate2"),
    });
    if (!confirmed) return;
    try {
      await deactivate({ userId });
      toast(t("instanceMembersSection.memberDeactivated"), { description: name });
    } catch (error) {
      toast(t("instanceMembersSection.couldntDeactivate"), {
        description: toAppError(error).message,
      });
    }
  };

  const onReactivate = async (userId: string, name: string) => {
    try {
      await reactivate({ userId });
      toast(t("instanceMembersSection.memberReactivated"), { description: name });
    } catch (error) {
      toast(t("instanceMembersSection.couldntReactivate"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <Show
      when={data.data.members.length > 0}
      fallback={<EmptyState icon="users" title={t("instanceMembersSection.noMembersYet")} />}
    >
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table} aria-label={t("instanceMembersSection.instanceMembers")}>
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>{t("common.member")}</th>
              <th class={tableClasses.headCell}>{t("common.role")}</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                {t("instanceMembersSection.provisioning")}
              </th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                {t("instanceMembersSection.lastSignIn")}
              </th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">{t("common.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={data.data.members}>
              {(member) => {
                const name =
                  member.username ?? member.email ?? t("instanceMembersSection.unnamedUser");
                const self = member.userId === data.data.callerId;
                const manageable =
                  !self && (member.role !== "owner" || data.data.callerRole === "owner");
                return (
                  <tr class={tableClasses.row}>
                    <td class={`${tableClasses.cell} w-full max-w-0`}>
                      <div class="flex min-w-0 items-center gap-2.5">
                        <Avatar name={name} size="sm" />
                        <span class="flex min-w-0 flex-col leading-tight">
                          <span
                            title={name}
                            class={`truncate font-medium ${member.deactivatedAt ? "text-muted line-through decoration-1" : ""}`}
                          >
                            {name}
                            <Show when={self}>
                              <span class="ms-1.5 text-xs font-normal text-muted">
                                {t("instanceMembersSection.you")}
                              </span>
                            </Show>
                          </span>
                          <Show when={member.email && member.email !== name}>
                            <span
                              class="truncate text-xs text-muted"
                              title={member.email ?? undefined}
                            >
                              {member.email}
                            </span>
                          </Show>
                        </span>
                      </div>
                    </td>
                    <td class={tableClasses.cell}>
                      <div class="flex flex-wrap items-center gap-1.5">
                        <Badge tone={member.role === "member" ? "neutral" : "info"}>
                          {ROLE_LABELS[member.role]}
                        </Badge>
                        <Show when={member.deactivatedAt}>
                          <Badge tone="danger">{t("instanceMembersSection.deactivated")}</Badge>
                        </Show>
                      </div>
                    </td>
                    <td
                      class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.md}`}
                    >
                      <div class="flex items-center gap-1.5">
                        <Show when={member.scim}>
                          <Badge>SCIM</Badge>
                        </Show>
                        <Show when={member.sso}>
                          <Badge>SSO</Badge>
                        </Show>
                        <Show when={!member.scim && !member.sso}>
                          <span class="text-[0.8125rem] text-muted">{t("common.studio")}</span>
                        </Show>
                      </div>
                    </td>
                    <td
                      class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.sm}`}
                    >
                      <Show when={member.lastSignInAt} fallback={t("common.never")}>
                        {(time) => <RelativeTime time={time()} />}
                      </Show>
                    </td>
                    <td class={`${tableClasses.cell} w-px`}>
                      <Show when={manageable}>
                        <div class="flex justify-end">
                          <RowMenu label={t("instanceMembersSection.actionsFor", { name })}>
                            <Show
                              when={member.deactivatedAt}
                              fallback={
                                <MenuItem
                                  destructive
                                  data-agent-confirm
                                  aria-label={t("instanceMembersSection.deactivate3", { name })}
                                  onSelect={() => void onDeactivate(member.userId, name)}
                                >
                                  <MenuItemIcon>
                                    <Icon name="x" class="size-4" />
                                  </MenuItemIcon>
                                  {t("instanceMembersSection.deactivate2")}
                                </MenuItem>
                              }
                            >
                              <MenuItem
                                aria-label={t("instanceMembersSection.reactivate", { name })}
                                onSelect={() => void onReactivate(member.userId, name)}
                              >
                                <MenuItemIcon>
                                  <Icon name="check" class="size-4" />
                                </MenuItemIcon>
                                {t("instanceMembersSection.reactivate2")}
                              </MenuItem>
                            </Show>
                          </RowMenu>
                        </div>
                      </Show>
                    </td>
                  </tr>
                );
              }}
            </For>
          </tbody>
        </table>
      </div>
      <ConfirmDialog controller={confirm.controller} />
    </Show>
  );
}
