import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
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
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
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
      title="Persisted queries"
      description={
        <>
          Register the GraphQL queries your frontends send, then call them by their SHA-256 id:{" "}
          <code class="font-mono text-xs text-ink">GET /graphql?id=…</code>, or Apollo's persisted
          query link. The CLI registers a folder of them with{" "}
          <code class="font-mono text-xs text-ink">tessera queries push</code>.
        </>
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
      title: `Delete ${name}?`,
      description: list.data.lockdown
        ? "Lockdown is on: requests that send this query or its id fail from now on."
        : "Requests that send only its id fail from now on; the full query still runs.",
      action: "Delete query",
    });
    if (!confirmed) return;
    try {
      await remove({ queryId });
      toast("Persisted query deleted", { description: name });
    } catch (error) {
      toast("Couldn't delete the query", { description: toAppError(error).message });
    }
  };

  return (
    <>
      <Card>
        <SwitchField
          label="Lockdown: run only persisted queries"
          description="API tokens and public requests may then run only the queries registered here. The Studio's playground isn't affected while it runs as you."
          checked={list.data.lockdown}
          disabled={!canWrite()}
          onCheckedChange={async (enabled) => {
            try {
              await setLockdown({ environmentId: workspace().environment._id, enabled });
              toast(enabled ? "Lockdown is on" : "Lockdown is off");
            } catch (error) {
              toast("Couldn't change lockdown", { description: toAppError(error).message });
            }
          }}
        />
      </Card>
      <Card title="Queries" flush>
        <Show
          when={list.data.queries.length > 0}
          fallback={
            <EmptyState
              icon="braces"
              title="No persisted queries yet"
              description={`Register the queries your sites send to ${workspace().environment.displayName}, so they can call them by id.`}
            />
          }
        >
          <div class={tableClasses.scroller}>
            <table class={tableClasses.table} aria-label="Persisted queries">
              <thead class={tableClasses.head}>
                <tr>
                  <th class={tableClasses.headCell}>Name</th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                    Id (SHA-256)
                  </th>
                  <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                    Registered
                  </th>
                  <th class={tableClasses.headCell}>
                    <span class="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                <For each={list.data.queries}>
                  {(row) => (
                    <tr class={tableClasses.row}>
                      <td class={tableClasses.cell}>
                        <div class="flex min-w-0 flex-col gap-0.5">
                          <span class="font-medium">{row.name ?? "Unnamed query"}</span>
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
                            label={`Copy the id of ${row.name ?? "the query"}`}
                            copied="Query id copied"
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
                          <RowMenu label={`Actions for query ${row.name ?? row.hash.slice(0, 12)}`}>
                            <MenuItem
                              onSelect={() => {
                                void navigator.clipboard.writeText(
                                  `${SITE_URL ?? ""}/graphql?id=${row.hash}`,
                                );
                                toast("Request URL copied");
                              }}
                            >
                              <MenuItemIcon>
                                <Icon name="link" class="size-4" />
                              </MenuItemIcon>
                              Copy request URL
                            </MenuItem>
                            <Show when={canWrite()}>
                              <MenuItem
                                destructive
                                aria-label={`Delete query ${row.name ?? row.hash.slice(0, 12)}`}
                                onSelect={() =>
                                  void onRemove(row._id, row.name ?? row.hash.slice(0, 12))
                                }
                              >
                                <MenuItemIcon>
                                  <Icon name="trash" class="size-4" />
                                </MenuItemIcon>
                                Delete query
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
        toast("Query registered", { description: `Id ${hash.slice(0, 12)}…` });
      } catch (cause) {
        setError(toAppError(cause).message);
      }
    },
  });

  return (
    <FormDrawer
      trigger="Register query"
      title="Register a persisted query"
      description={`For the ${workspace().environment.displayName} environment. Its id is the SHA-256 of the exact text, so send the same text, or just the id.`}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(EMPTY_QUERY);
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel="Register query"
      submitting={form.isSubmitting()}
    >
      <FormGroup title="Query">
        <TextField
          label="Name"
          description="Optional; the operation's name when left empty."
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
