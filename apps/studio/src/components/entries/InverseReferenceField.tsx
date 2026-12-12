import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { type FieldDef, type ModelDef, pairOfInverse, type ReferencePair } from "@tessera-cms/core";
import { Badge, Button, Icon, IconButton, Skeleton } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { EntryDrawer } from "./EntryDrawer";
import { EntryPicker, SummaryStatus } from "./EntryPicker";
import { FieldFooter, FieldHeading, FieldName } from "./FieldInput";

/**
 * Edits the inverse side of a two-way reference (docs/SCHEMA.md). The field stores nothing: it
 * lists the entries of the owning model whose field points at this entry. Linking and unlinking
 * here changes those entries, so the changes are collected, shown with the entries they will
 * save, and saved on their own, apart from this entry's save.
 */
export function InverseReferenceField(props: {
  label: string;
  name: string;
  description?: string | undefined;
  field: FieldDef;
  locale: string;
  /** The entry being edited; null while it's new and nothing can point at it yet. */
  entryId: string | null;
  addon?: JSX.Element;
}) {
  const workspace = useWorkspace();
  const pair = () => {
    const { snapshot } = workspace();
    const model = snapshot.models.find((candidate) =>
      candidate.fields.some((field) => field.id === props.field.id),
    );
    return model ? pairOfInverse(snapshot, model, props.field) : null;
  };
  const labelId = () => `${props.name}-label`;
  return (
    <fieldset class="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0" aria-labelledby={labelId()}>
      <FieldHeading
        field={props.field}
        locale={props.locale}
        addon={props.addon}
        label={
          <span id={labelId()} class="flex items-center gap-2 text-sm font-medium">
            <FieldName field={props.field} />
            <Badge tone="neutral">{t("inverseReferenceField.inverse")}</Badge>
          </span>
        }
      />
      <Show when={pair()}>
        {(found) => (
          <Show
            when={props.entryId}
            fallback={
              <p class="m-0 rounded-lg border border-dashed border-zinc-300 px-3 py-2.5 text-xs text-muted dark:border-zinc-700">
                {t("inverseReferenceField.saveThisEntryFirstThenLink", {
                  displayName: found().ownerModel.displayName,
                })}
              </p>
            }
          >
            {(entryId) => (
              <InverseLinks
                label={props.label}
                name={props.name}
                field={props.field}
                pair={found()}
                locale={props.locale}
                entryId={entryId() as Id<"entries">}
              />
            )}
          </Show>
        )}
      </Show>
      <FieldFooter id={props.name} description={props.description} />
    </fieldset>
  );
}

/** The links of a saved entry: what's linked now, the pending changes, and saving them. */
function InverseLinks(props: {
  label: string;
  name: string;
  field: FieldDef;
  pair: ReferencePair;
  locale: string;
  entryId: Id<"entries">;
}) {
  const workspace = useWorkspace();
  const update = useConvexMutation(api.inverseLinks.update);
  const [added, setAdded] = createSignal<Id<"entries">[]>([]);
  const [removed, setRemoved] = createSignal<Id<"entries">[]>([]);
  const [picking, setPicking] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [error, setError] = createSignal<string>();
  // The entry open in the sheet; it stays set while the sheet animates closed.
  const [editing, setEditingTarget] = createSignal<{
    model: ModelDef;
    entryId: Id<"entries"> | null;
  }>();
  const [editorOpen, setEditorOpen] = createSignal(false);
  const edit = (entryId: Id<"entries"> | null) => {
    setEditingTarget({ model: props.pair.ownerModel, entryId });
    setEditorOpen(true);
  };

  const links = useQuery(() =>
    convexQuery(api.inverseLinks.list, {
      entryId: props.entryId,
      field: props.field.apiId,
      stage: "DRAFT",
    }),
  );
  const linked = () => (links.isSuccess ? links.data.ids : []);
  // Linked entries, then the ones about to be linked.
  const shown = () => [...linked(), ...added().filter((id) => !linked().includes(id))];
  const summaries = useQuery(() =>
    convexQuery(api.entries.summaries, {
      environmentId: workspace().environment._id,
      entryIds: shown(),
      locale: props.locale,
    }),
  );
  const titleOf = (id: Id<"entries">) =>
    (summaries.isSuccess ? summaries.data : []).find((entry) => entry?.id === id)?.title ??
    t("common.untitled");

  const owners = () => props.pair.ownerModel.displayName;
  /** A single field holds one entry: linking another unlinks the ones before. */
  const replaced = () =>
    !props.field.list && added().length > 0
      ? linked().filter((id) => !added().includes(id) && !removed().includes(id))
      : [];
  const connecting = () => added().filter((id) => !linked().includes(id));
  const disconnecting = () => [...removed(), ...replaced()];
  const changes = () => connecting().length + disconnecting().length;
  const limit = () => (links.isSuccess ? links.data.limit : 50);
  const add = (ids: Id<"entries">[]) => {
    setError(undefined);
    setRemoved(removed().filter((id) => !ids.includes(id)));
    const fresh = ids.filter((id) => !linked().includes(id));
    setAdded(props.field.list ? [...new Set([...added(), ...fresh])] : fresh.slice(0, 1));
  };
  const toggle = (id: Id<"entries">) => {
    setError(undefined);
    if (added().includes(id)) setAdded(added().filter((other) => other !== id));
    else if (removed().includes(id)) setRemoved(removed().filter((other) => other !== id));
    else setRemoved([...removed(), id]);
  };
  const discard = () => {
    setAdded([]);
    setRemoved([]);
    setError(undefined);
  };
  const save = async () => {
    setBusy(true);
    setError(undefined);
    try {
      const saved = await update({
        entryId: props.entryId,
        field: props.field.apiId,
        locale: props.locale,
        connect: connecting(),
        disconnect: removed(),
      });
      setAdded([]);
      setRemoved([]);
      toast(t("inverseReferenceField.saved", { count: saved.length, owners: owners() }));
    } catch (caught) {
      setError(toAppError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div
        class={`flex flex-col overflow-hidden rounded-lg border ${
          error() ? "border-red-400 dark:border-red-500/60" : "border-line"
        } bg-surface shadow-xs`}
      >
        <Loading fallback={<Skeleton class="m-3 h-9 w-auto" />}>
          <Show when={shown().length > 0}>
            <ul
              class="m-0 flex list-none flex-col divide-y divide-line p-0"
              aria-label={props.label}
            >
              <For each={shown()}>
                {(id, index) => {
                  const summary = () => summaries.data[index()] ?? null;
                  const state = () =>
                    added().includes(id)
                      ? "add"
                      : removed().includes(id) || replaced().includes(id)
                        ? "remove"
                        : "kept";
                  return (
                    <li class="flex items-center gap-3 px-3 py-2 text-sm">
                      <span class="flex size-8 shrink-0 items-center justify-center rounded-md bg-canvas text-muted ring-1 ring-line ring-inset">
                        <Icon name="fileText" />
                      </span>
                      <span class="min-w-0 flex-1">
                        <span
                          class={`block truncate font-medium ${
                            state() === "remove" ? "text-muted line-through" : ""
                          }`}
                          title={summary()?.title ?? t("common.untitled")}
                        >
                          {summary()?.title ?? t("common.untitled")}
                        </span>
                        <span class="block text-xs text-muted">{owners()}</span>
                      </span>
                      <Show
                        when={state() !== "kept"}
                        fallback={
                          <Show when={summary()}>
                            {(entry) => <SummaryStatus entry={entry()} />}
                          </Show>
                        }
                      >
                        <Badge tone={state() === "add" ? "info" : "warning"}>
                          {state() === "add"
                            ? t("inverseReferenceField.willBeLinked")
                            : t("inverseReferenceField.willBeUnlinked")}
                        </Badge>
                      </Show>
                      <IconButton
                        icon="pencil"
                        variant="ghost"
                        size="sm"
                        label={t("inverseReferenceField.edit", {
                          title: summary()?.title ?? t("common.entry"),
                        })}
                        onClick={() => edit(id)}
                      />
                      <Show when={!replaced().includes(id)}>
                        <IconButton
                          icon={state() === "kept" ? "x" : "history"}
                          variant="ghost"
                          size="sm"
                          label={
                            state() === "kept"
                              ? t("inverseReferenceField.unlink", {
                                  title: summary()?.title ?? t("common.entry"),
                                })
                              : t("inverseReferenceField.undoFor", {
                                  title: summary()?.title ?? t("common.entry"),
                                })
                          }
                          onClick={() => toggle(id)}
                        />
                      </Show>
                    </li>
                  );
                }}
              </For>
            </ul>
          </Show>
          <Show when={links.isSuccess && links.data.more}>
            <p class="m-0 border-t border-line px-3 py-2 text-xs text-muted">
              {t("inverseReferenceField.showingTheLatestFilterEntriesBy", {
                count: linked().length,
                owners: owners(),
                displayName: props.pair.owner.displayName,
              })}
            </p>
          </Show>
        </Loading>
        <div
          class={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${
            shown().length > 0 ? "border-t border-line bg-canvas/50" : ""
          }`}
        >
          <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
            <Icon name="link" class="size-3.5" />
            {props.field.list
              ? t("inverseReferenceField.linkEntries", { owners: owners() })
              : t("inverseReferenceField.chooseAEntry", { owners: owners() })}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => edit(null)}>
            <Icon name="plus" class="size-3.5" />
            {t("inverseReferenceField.create", { owners: owners() })}
          </Button>
          <Show when={shown().length === 0}>
            <span class="ms-auto text-xs text-muted">
              {t("inverseReferenceField.nothingLinkedYet")}
            </span>
          </Show>
        </div>
        <Show when={changes() > 0}>
          <div
            class="flex flex-col gap-2 border-t border-line bg-brand-soft px-3 py-2.5"
            role="status"
          >
            <p class="m-0 text-xs">
              {t("inverseReferenceField.theseLinksAreStoredOnThe", {
                owners: owners(),
                displayName: props.pair.owner.displayName,
                changes: changes(),
              })}
            </p>
            <ul class="m-0 flex list-none flex-col gap-0.5 p-0 text-xs">
              <For each={connecting()}>
                {(id) => (
                  <li>
                    <span class="font-medium">{titleOf(id)}</span>: “{props.pair.owner.displayName}”
                    {props.pair.owner.list
                      ? t("inverseReferenceField.gainsThisEntry")
                      : t("inverseReferenceField.becomesThisEntry")}
                  </li>
                )}
              </For>
              <For each={disconnecting()}>
                {(id) => (
                  <li>
                    <span class="font-medium">{titleOf(id)}</span>: “{props.pair.owner.displayName}”
                    {props.pair.owner.list
                      ? t("inverseReferenceField.losesThisEntry")
                      : t("inverseReferenceField.isCleared")}
                  </li>
                )}
              </For>
            </ul>
            <Show when={changes() > limit()}>
              <p class="m-0 text-xs text-red-600 dark:text-red-400">
                {t("inverseReferenceField.oneSaveCanChangeAtMost", { limit: limit() })}
              </p>
            </Show>
            <div class="flex items-center gap-2">
              <Button
                size="sm"
                variant="outline"
                disabled={busy() || changes() > limit()}
                onClick={save}
              >
                {busy()
                  ? t("common.saving")
                  : t("inverseReferenceField.save", { changes: changes(), owners: owners() })}
              </Button>
              <Button size="sm" variant="ghost" disabled={busy()} onClick={discard}>
                {t("common.discard")}
              </Button>
            </div>
          </div>
        </Show>
      </div>
      <p class="m-0 text-xs text-muted">
        {t("inverseReferenceField.readFromALinkShowsOn", {
          owners: owners(),
          displayName: props.pair.owner.displayName,
        })}
      </p>
      <Show when={error()}>
        <p role="alert" class="m-0 text-xs text-red-600 dark:text-red-400">
          {error()}
        </p>
      </Show>
      <EntryPicker
        open={picking()}
        onOpenChange={setPicking}
        title={t("inverseReferenceField.linkEntries", { owners: owners() })}
        modelIds={[props.pair.ownerModel.id]}
        locale={props.locale}
        multiple={props.field.list}
        excludeIds={shown().filter((id) => !removed().includes(id))}
        onPick={add}
      />
      <Show when={editing()}>
        {(target) => (
          <EntryDrawer
            open={editorOpen()}
            onOpenChange={setEditorOpen}
            model={target().model}
            entryId={target().entryId}
            locale={props.locale}
            onCreated={(entryId) => add([entryId])}
            onDeleted={(entryId) => {
              setAdded(added().filter((id) => id !== entryId));
              setRemoved(removed().filter((id) => id !== entryId));
            }}
          />
        )}
      </Show>
    </>
  );
}
