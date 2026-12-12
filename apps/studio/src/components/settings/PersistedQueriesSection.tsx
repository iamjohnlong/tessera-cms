import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  RelativeTime,
  SwitchField,
  TextAreaField,
  TextField,
  tableClasses,
} from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  CopyButton,
  FormError,
  FormGroup,
  Mono,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

/** Where the deployment serves HTTP actions; the GraphQL endpoint lives there. */
const SITE_URL = import.meta.env.VITE_CONVEX_SITE_URL as string | undefined;

/** Persisted queries (API-10): GraphQL queries registered by hash, and lockdown. */
export function PersistedQueriesSection() {
  const workspace = useWorkspace();
  return (
    <SettingsSection
      id="persisted-queries"
      title={t("persistedQueriesSection.persistedQueries")}
      description={
        <Trans
          message="persistedQueriesSection.registerTheGraphqlQueriesYourFrontends"
          tags={{
            code: (children) => <code class="font-mono text-xs text-ink">{children}</code>,
            code2: (children) => <code class="font-mono text-xs text-ink">{children}</code>,
          }}
        />
      }
      actions={
        <Show
          when={workspace().permissions.includes("settings:write")}
          fallback={<ViewOnlyBadge permission="settings:write" />}
        >
          <RegisterDrawer />
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton />}>
        <PersistedQueries />
      </Loading>
    </SettingsSection>
  );
}

function PersistedQueries() {
  const workspace = useWorkspace();
  const canWrite = () => workspace().permissions.includes("settings:write");
  const list = useQuery(() =>
    convexQuery(api.persistedQueries.list, { environmentId: workspace().environment._id }),
  );
  const setLockdown = useConvexMutation(api.persistedQueries.setLockdown);
  const remove = useConvexMutation(api.persistedQueries.remove);
  const confirm = createConfirm<Confirmation>();

  const onRemove = async (queryId: Id<"persistedQueries">, name: string) => {
    const confirmed = await confirm({
      title: t("persistedQueriesSection.delete", { name }),
      description: list.data.lockdown
        ? t("persistedQueriesSection.lockdownIsOnRequestsThatSend")
        : t("persistedQueriesSection.requestsThatSendOnlyItsId"),
      action: t("persistedQueriesSection.deleteQuery"),
    });
    if (!confirmed) return;
    try {
      await remove({ queryId });
      toast(t("persistedQueriesSection.persistedQueryDeleted"), { description: name });
    } catch (error) {
      toast(t("persistedQueriesSection.couldntDeleteTheQuery"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <>
      <Card>
        <SwitchField
          label={t("persistedQueriesSection.lockdownRunOnlyPersistedQueries")}
          description={t("persistedQueriesSection.apiTokensAndPublicRequestsMay")}
          checked={list.data.lockdown}
          disabled={!canWrite()}
          onCheckedChange={async (enabled) => {
            try {
              await setLockdown({ environmentId: workspace().environment._id, enabled });
              toast(
                enabled
                  ? t("persistedQueriesSection.lockdownIsOn")
                  : t("persistedQueriesSection.lockdownIsOff"),
              );
            } catch (error) {
              toast(t("persistedQueriesSection.couldntChangeLockdown"), {
                description: toAppError(error).message,
              });
            }
          }}
        />
      </Card>
      <Card title={t("persistedQueriesSection.queries")} flush>
        <Show
          when={list.data.queries.length > 0}
          fallback={
            <EmptyState
              icon="braces"
              title={t("persistedQueriesSection.noPersistedQueriesYet")}
              description={t("persistedQueriesSection.registerTheQueriesYourSitesSend", {
                displayName: workspace().environment.displayName,
              })}
            />
          }
        >
          <div class={tableClasses.scroller}>
            <table
              class={tableClasses.table}
              aria-label={t("persistedQueriesSection.persistedQueries")}
            >
              <thead class={tableClasses.head}>
                <tr>
                  <th class={tableClasses.headCell}>{t("common.name")}</th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                    {t("persistedQueriesSection.idSha256")}
                  </th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                    {t("persistedQueriesSection.registered")}
                  </th>
                  <th class={tableClasses.headCell}>
                    <span class="sr-only">{t("common.actions")}</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={list.data.queries}>
                  {(row) => (
                    <tr class={tableClasses.row}>
                      <td class={tableClasses.cell}>
                        <div class="flex min-w-0 flex-col gap-0.5">
                          <span class="font-medium">
                            {row.name ?? t("persistedQueriesSection.unnamedQuery")}
                          </span>
                          <span
                            class="max-w-md truncate font-mono text-xs text-muted"
                            title={row.query}
                          >
                            {row.query.replace(/\s+/g, " ").trim()}
                          </span>
                        </div>
                      </td>
                      <td
                        class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.sm}`}
                      >
                        <span class="inline-flex items-center gap-0.5">
                          <Mono title={row.hash}>{row.hash.slice(0, 12)}…</Mono>
                          <CopyButton
                            value={row.hash}
                            label={t("persistedQueriesSection.copyTheIdOf", {
                              name: row.name ?? t("persistedQueriesSection.theQuery"),
                            })}
                            copied={t("persistedQueriesSection.queryIdCopied")}
                          />
                        </span>
                      </td>
                      <td
                        class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.md}`}
                      >
                        <RelativeTime time={row.createdAt} />
                      </td>
                      <td class={`${tableClasses.cell} w-px`}>
                        <div class="flex justify-end">
                          <RowMenu
                            label={t("persistedQueriesSection.actionsForQuery", {
                              name: row.name ?? row.hash.slice(0, 12),
                            })}
                          >
                            <MenuItem
                              onSelect={() => {
                                void navigator.clipboard.writeText(
                                  `${SITE_URL ?? ""}/graphql?id=${row.hash}`,
                                );
                                toast(t("persistedQueriesSection.requestUrlCopied"));
                              }}
                            >
                              <MenuItemIcon>
                                <Icon name="link" class="size-4" />
                              </MenuItemIcon>
                              {t("persistedQueriesSection.copyRequestUrl")}
                            </MenuItem>
                            <Show when={canWrite()}>
                              <MenuItem
                                destructive
                                aria-label={t("persistedQueriesSection.deleteQuery2", {
                                  name: row.name ?? row.hash.slice(0, 12),
                                })}
                                onSelect={() =>
                                  void onRemove(row._id, row.name ?? row.hash.slice(0, 12))
                                }
                              >
                                <MenuItemIcon>
                                  <Icon name="trash" class="size-4" />
                                </MenuItemIcon>
                                {t("persistedQueriesSection.deleteQuery")}
                              </MenuItem>
                            </Show>
                          </RowMenu>
                        </div>
                      </td>
                    </tr>
                  )}
                </For>
              </tbody>
            </table>
          </div>
        </Show>
      </Card>
      <ConfirmDialog controller={confirm.controller} />
    </>
  );
}

interface QueryFormValues extends Record<string, unknown> {
  name: string;
  query: string;
}

const EMPTY_QUERY: QueryFormValues = { name: "", query: "" };

function RegisterDrawer() {
  const workspace = useWorkspace();
  const register = useConvexMutation(api.persistedQueries.register);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);

  const form = createForm<QueryFormValues>({
    defaultValues: EMPTY_QUERY,
    onSubmit: async (values) => {
      try {
        const hash = await register({
          environmentId: workspace().environment._id,
          query: values.query,
          ...(values.name.trim() ? { name: values.name } : {}),
        });
        setOpen(false);
        toast(t("persistedQueriesSection.queryRegistered"), {
          description: t("persistedQueriesSection.id", { hash: hash.slice(0, 12) }),
        });
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  return (
    <FormDrawer
      trigger={t("persistedQueriesSection.registerQuery")}
      title={t("persistedQueriesSection.registerAPersistedQuery")}
      description={t("persistedQueriesSection.forTheEnvironmentItsIdIs", {
        displayName: workspace().environment.displayName,
      })}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(EMPTY_QUERY);
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={t("persistedQueriesSection.registerQuery")}
      submitting={form.isSubmitting()}
    >
      <FormGroup title={t("common.query")}>
        <TextField
          label={t("common.name")}
          description={t("persistedQueriesSection.optionalTheOperationsNameWhenLeft")}
          placeholder="LatestPosts"
          value={form.values().name}
          onValueChange={(value) => form.setValue("name", value)}
        />
        <TextAreaField
          label="GraphQL"
          rows={10}
          value={form.values().query}
          onValueChange={(value) => form.setValue("query", value)}
        />
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
