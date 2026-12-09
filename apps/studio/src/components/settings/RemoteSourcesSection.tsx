import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  PasswordField,
  RelativeTime,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { issuesOf } from "~/components/remote/remoteUi";
import { IssueList } from "~/components/schema/schemaEdit";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  Mono,
  REVEAL_ON_HOVER,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";
import { RemoteSourceDrawer } from "./RemoteSourceDrawer";

type Source = FunctionReturnType<typeof api.remoteSources.list>[number];

/** A duration in seconds as short text: "Off", "45 s", "5 min", "2 h", "1 d". */
export function formatSeconds(seconds: number): string {
  if (seconds === 0) return "Off";
  if (seconds < 60) return `${seconds} s`;
  if (seconds < 3600) return `${Math.round(seconds / 60)} min`;
  if (seconds < 86_400) return `${Math.round(seconds / 3600)} h`;
  return `${Math.round(seconds / 86_400)} d`;
}

/**
 * The environment's remote sources (FED-01..03, docs/REMOTE-CONTENT.md): REST and GraphQL APIs
 * that remote fields, external references and top-level remote fields read.
 */
export function RemoteSourcesSection() {
  const workspace = useWorkspace();
  const sources = useQuery(() =>
    convexQuery(api.remoteSources.list, { environmentId: workspace().environment._id }),
  );
  const remove = useConvexMutation(api.remoteSources.remove);
  const clearCache = useConvexMutation(api.remoteSources.clearCache);
  const confirm = createConfirm<Confirmation>();
  const [editing, setEditing] = createSignal<Id<"remoteSources"> | null>(null);
  const [adding, setAdding] = createSignal(false);
  const canWrite = () => workspace().permissions.includes("settings:write");

  const onDelete = async (source: Source) => {
    const confirmed = await confirm({
      title: `Delete ${source.name}?`,
      description:
        "Its secrets, cached responses and debug log are removed. Fields that read it must be deleted first.",
      action: "Delete source",
    });
    if (!confirmed) return;
    try {
      await remove({ id: source._id });
      toast("Remote source deleted", { description: source.name });
    } catch (error) {
      toast("Couldn't delete the source", { description: toAppError(error).message });
    }
  };

  const onClearCache = async (source: Source) => {
    try {
      const count = await clearCache({ id: source._id });
      toast("Cache cleared", {
        description: `${count} cached ${count === 1 ? "response" : "responses"} of ${source.name} removed.`,
      });
    } catch (error) {
      toast("Couldn't clear the cache", { description: toAppError(error).message });
    }
  };

  return (
    <SettingsSection
      id="remote-sources"
      title="Remote sources"
      description="REST and GraphQL APIs your content reads from: remote fields, external references and top-level Query fields."
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <Button variant="solid" onClick={() => setAdding(true)}>
            <Icon name="plus" class="size-4" />
            Add source
          </Button>
        </Show>
      }
    >
      <Card flush>
        <Loading fallback={<RowsSkeleton />}>
          <Show
            when={sources.data.length > 0}
            fallback={
              <EmptyState
                icon="database"
                title="No remote sources yet"
                description="Connect a product catalog, a pricing API or any REST or GraphQL service, then add remote fields and external references to your models."
                action={
                  <Show when={canWrite()}>
                    <Button variant="outline" size="sm" onClick={() => setAdding(true)}>
                      Add source
                    </Button>
                  </Show>
                }
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label="Remote sources">
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>Source</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Host</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>
                      Type prefix
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>Cache</th>
                    <th class={tableClasses.headCell}>Status</th>
                    <th class={tableClasses.headCell}>
                      <span class="sr-only">Actions</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={sources.data}>
                    {(source) => {
                      let host = source.url;
                      try {
                        host = new URL(source.url).host;
                      } catch {
                        // An unsaved or odd URL shows as written.
                      }
                      return (
                        <tr class={tableClasses.row}>
                          <td class={`${tableClasses.cell} max-w-72`}>
                            <div class="flex items-center gap-2.5">
                              <span class="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-brand-soft text-brand">
                                <Icon
                                  name={source.kind === "graphql" ? "braces" : "database"}
                                  class="size-3.5"
                                />
                              </span>
                              <div class="flex min-w-0 flex-col">
                                <span class="truncate font-medium">{source.name}</span>
                                <span class="truncate text-xs text-muted">
                                  {source.kind === "graphql" ? "GraphQL" : "REST"}
                                  {source.preset ? ` · ${source.preset} preset` : ""} ·{" "}
                                  {source.types.length}{" "}
                                  {source.types.length === 1 ? "type" : "types"}
                                </span>
                              </div>
                            </div>
                          </td>
                          <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                            <Mono title={source.url} class="max-w-56 truncate">
                              {host}
                            </Mono>
                          </td>
                          <td class={`${tableClasses.cell} ${tableClasses.hideBelow.lg}`}>
                            <Mono>{source.typePrefix}</Mono>
                          </td>
                          <td
                            class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap ${tableClasses.hideBelow.lg}`}
                          >
                            {formatSeconds(source.cacheTtlSeconds)}
                          </td>
                          <td class={`${tableClasses.cell} whitespace-nowrap`}>
                            <div class="flex items-center gap-2">
                              <Show
                                when={source.debug}
                                fallback={<Badge tone="success">Ready</Badge>}
                              >
                                <Badge tone="warning">Debug logging</Badge>
                              </Show>
                              <span class="text-xs text-muted">
                                <RelativeTime time={source.updatedAt} />
                              </span>
                            </div>
                          </td>
                          <td class={`${tableClasses.cell} w-px`}>
                            <Show when={canWrite()}>
                              <div class="flex items-center justify-end gap-1">
                                <div class={REVEAL_ON_HOVER}>
                                  <Button
                                    variant="ghost"
                                    size="sm"
                                    aria-label={`Edit remote source ${source.name}`}
                                    onClick={() => setEditing(source._id)}
                                  >
                                    Edit
                                  </Button>
                                </div>
                                <RowMenu label={`Actions for remote source ${source.name}`}>
                                  <MenuItem onSelect={() => setEditing(source._id)}>
                                    <MenuItemIcon>
                                      <Icon name="pencil" class="size-4" />
                                    </MenuItemIcon>
                                    Edit source
                                  </MenuItem>
                                  <MenuItem onSelect={() => void onClearCache(source)}>
                                    <MenuItemIcon>
                                      <Icon name="history" class="size-4" />
                                    </MenuItemIcon>
                                    Clear cache
                                  </MenuItem>
                                  <MenuItem
                                    destructive
                                    aria-label={`Delete remote source ${source.name}`}
                                    onSelect={() => void onDelete(source)}
                                  >
                                    <MenuItemIcon>
                                      <Icon name="trash" class="size-4" />
                                    </MenuItemIcon>
                                    Delete source
                                  </MenuItem>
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
          </Show>
        </Loading>
      </Card>
      <AddSourceDialog
        open={adding()}
        onOpenChange={setAdding}
        onCreated={(id) => {
          setAdding(false);
          setEditing(id);
        }}
      />
      <RemoteSourceDrawer id={editing()} onClose={() => setEditing(null)} />
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
  );
}

/** "Add source": a blank REST or GraphQL source, or a commerce preset with its inputs. */
function AddSourceDialog(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreated: (id: Id<"remoteSources">) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-xl gap-0 p-0">
        <Show when={props.open}>
          <AddSourceBody onCreated={props.onCreated} />
        </Show>
      </DialogContent>
    </Dialog>
  );
}

const BLANK_CHOICES = [
  {
    id: "rest",
    name: "REST",
    description: "JSON over HTTP: you describe the responses in SDL.",
    icon: "database",
  },
  {
    id: "graphql",
    name: "GraphQL",
    description: "Any GraphQL endpoint; import its types by introspection.",
    icon: "braces",
  },
] as const;

/** The dialog's body; created when it opens, so each open starts fresh. */
function AddSourceBody(props: { onCreated: (id: Id<"remoteSources">) => void }) {
  const workspace = useWorkspace();
  const presets = useQuery(() => convexQuery(api.remoteSources.presets, {}));
  const create = useConvexMutation(api.remoteSources.create);
  const [choice, setChoice] = createSignal<string>("rest");
  const [name, setName] = createSignal("");
  const [inputs, setInputs] = createSignal<Record<string, string>>({});
  const [issues, setIssues] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal(false);
  const preset = () => presets.data.find((candidate) => candidate.id === choice());

  const submit = async () => {
    setBusy(true);
    setIssues([]);
    try {
      const chosen = preset();
      const id = await create({
        environmentId: workspace().environment._id,
        kind: chosen?.kind ?? (choice() === "graphql" ? "graphql" : "rest"),
        ...(chosen ? { preset: chosen.id, inputs: inputs() } : {}),
        ...(name().trim() ? { name: name().trim() } : {}),
      });
      toast("Remote source added", { description: name().trim() || chosen?.name });
      props.onCreated(id);
    } catch (error) {
      setIssues(issuesOf(error));
    } finally {
      setBusy(false);
    }
  };

  const optionClass =
    "flex items-start gap-3 rounded-lg border border-line bg-surface p-3 text-left shadow-xs transition-colors hover:border-zinc-300 hover:bg-canvas/60 focus-visible:outline-2 focus-visible:outline-brand aria-pressed:border-brand aria-pressed:ring-1 aria-pressed:ring-brand dark:hover:border-zinc-700";

  return (
    <form
      class="flex max-h-[85dvh] flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
        <DialogTitle class="text-base font-semibold">Add remote source</DialogTitle>
        <DialogDescription class="text-[0.8125rem] text-muted">
          Start blank or from a commerce preset. Everything a preset fills in stays editable.
        </DialogDescription>
      </header>
      <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 pb-5">
        <fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
          <legend class="mb-2 text-xs font-medium text-muted">Blank</legend>
          <div class="grid grid-cols-2 gap-2">
            <For each={BLANK_CHOICES}>
              {(option) => (
                <button
                  type="button"
                  class={optionClass}
                  aria-pressed={choice() === option.id ? "true" : "false"}
                  onClick={() => setChoice(option.id)}
                >
                  <span class="flex size-8 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand">
                    <Icon name={option.icon} class="size-4" />
                  </span>
                  <span class="flex min-w-0 flex-col">
                    <span class="text-[0.8125rem] font-medium">{option.name}</span>
                    <span class="text-xs text-muted">{option.description}</span>
                  </span>
                </button>
              )}
            </For>
          </div>
        </fieldset>
        <fieldset class="m-0 flex flex-col gap-2 border-0 p-0">
          <legend class="mb-2 text-xs font-medium text-muted">Presets</legend>
          <Loading fallback={<RowsSkeleton rows={2} />}>
            <div class="grid grid-cols-3 gap-2">
              <For each={presets.data}>
                {(option) => (
                  <button
                    type="button"
                    class={`${optionClass} flex-col`}
                    aria-pressed={choice() === option.id ? "true" : "false"}
                    onClick={() => setChoice(option.id)}
                  >
                    <span class="text-[0.8125rem] font-medium">{option.name}</span>
                    <span class="line-clamp-3 text-xs text-muted">{option.description}</span>
                  </button>
                )}
              </For>
            </div>
          </Loading>
        </fieldset>
        <div class="flex flex-col gap-3 border-t border-line pt-4">
          <TextField
            label="Name"
            placeholder={
              preset()?.name ?? (choice() === "graphql" ? "GraphQL source" : "REST source")
            }
            value={name()}
            onValueChange={setName}
          />
          <Show when={preset()}>
            {(chosen) => (
              <For each={chosen().inputs}>
                {(input) => (
                  <Show
                    when={input.secret}
                    fallback={
                      <TextField
                        label={input.label}
                        placeholder={input.placeholder}
                        value={inputs()[input.name] ?? ""}
                        onValueChange={(value) => setInputs({ ...inputs(), [input.name]: value })}
                      />
                    }
                  >
                    <PasswordField
                      label={input.label}
                      description={`Stored sealed as the secret "${input.name}"; it can't be read back.`}
                      autocomplete="new-password"
                      value={inputs()[input.name] ?? ""}
                      onValueChange={(value) => setInputs({ ...inputs(), [input.name]: value })}
                    />
                  </Show>
                )}
              </For>
            )}
          </Show>
        </div>
        <IssueList issues={issues()} />
      </div>
      <footer class="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
        <DialogClose>Cancel</DialogClose>
        <Button type="submit" variant="solid" disabled={busy()}>
          Add source
        </Button>
      </footer>
    </form>
  );
}
