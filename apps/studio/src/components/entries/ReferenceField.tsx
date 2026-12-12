import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import type { FieldDef, ModelDef } from "@tessera-cms/core";
import { Button, Icon, IconButton, Skeleton } from "@tessera-cms/ui";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/solid/menu";
import { createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { EntryDrawer } from "./EntryDrawer";
import { EntryPicker, SummaryStatus, useModelName } from "./EntryPicker";
import { FieldFooter, FieldHeading, FieldName } from "./FieldInput";

/** The entry ids held by a reference field's value: one id, a list of ids, or nothing. */
const idsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? [value]
      : [];

/**
 * Edits a reference field: the chosen entries with their titles and stages, a picker for
 * existing entries, and "Create" for new ones. Entries open for editing in a sheet stacked on
 * the page. Lists can be reordered.
 */
export function ReferenceField(props: {
  label: string;
  name: string;
  description?: string | undefined;
  error?: string | undefined;
  required: boolean;
  field: FieldDef;
  locale: string;
  value: unknown;
  onValueChange: (value: string | string[] | null) => void;
  /** The field's actions, beside its label. */
  addon?: JSX.Element;
  /** The entry being edited, for suggested references (semantic search); null when new. */
  entryId?: string | null;
}) {
  const workspace = useWorkspace();
  const modelName = useModelName();
  const [picking, setPicking] = createSignal(false);
  // The entry open in the sheet; it stays set while the sheet animates closed.
  const [editing, setEditingTarget] = createSignal<{
    model: ModelDef;
    entryId: Id<"entries"> | null;
  }>();
  const [editorOpen, setEditorOpen] = createSignal(false);
  const setEditing = (target: { model: ModelDef; entryId: Id<"entries"> | null }) => {
    setEditingTarget(target);
    setEditorOpen(true);
  };

  const ids = () => idsOf(props.value);
  const allowedModels = () =>
    workspace().snapshot.models.filter((model) =>
      (props.field.config?.allowedModelIds ?? []).includes(model.id),
    );
  const summaries = useQuery(() =>
    convexQuery(api.entries.summaries, {
      environmentId: workspace().environment._id,
      entryIds: ids(),
      locale: props.locale,
    }),
  );
  const setIds = (next: string[]) =>
    props.onValueChange(props.field.list ? next : (next[0] ?? null));
  const add = (entryIds: string[]) =>
    setIds(
      props.field.list ? [...ids(), ...entryIds.filter((id) => !ids().includes(id))] : entryIds,
    );
  const move = (index: number, by: number) => {
    const next = [...ids()];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    setIds(next);
  };
  const canAdd = () => props.field.list || ids().length === 0;
  const labelId = () => `${props.name}-label`;

  return (
    <fieldset
      class="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
      aria-labelledby={labelId()}
      aria-describedby={props.error ? `${props.name}-error` : undefined}
    >
      <FieldHeading
        field={props.field}
        locale={props.locale}
        addon={props.addon}
        label={
          <span id={labelId()} class="text-sm font-medium">
            <FieldName field={props.field} />
          </span>
        }
      />
      <div
        class={`flex flex-col overflow-hidden rounded-lg border ${
          props.error
            ? "border-red-400 dark:border-red-500/60"
            : ids().length > 0
              ? "border-line"
              : "border-zinc-300 dark:border-zinc-700"
        } ${ids().length > 0 ? "bg-surface shadow-xs" : "border-dashed"}`}
      >
        <Loading fallback={<Skeleton class="m-3 h-9 w-auto" />}>
          <Show when={ids().length > 0}>
            <ul
              class="m-0 flex list-none flex-col divide-y divide-line p-0"
              aria-label={props.label}
            >
              <For each={ids()}>
                {(id, index) => {
                  const summary = () => summaries.data[index()] ?? null;
                  return (
                    <li class="group/row flex items-center gap-3 px-3 py-2 text-sm">
                      <span class="flex size-8 shrink-0 items-center justify-center rounded-md bg-canvas text-muted ring-1 ring-line ring-inset">
                        <Icon name="fileText" />
                      </span>
                      <Show
                        when={summary()}
                        fallback={
                          <span class="min-w-0 flex-1 text-muted">
                            <Trans
                              message="referenceField.missingEntry"
                              values={{ id }}
                              tags={{ code: (children) => <code class="text-xs">{children}</code> }}
                            />
                          </span>
                        }
                      >
                        {(entry) => (
                          <>
                            <span class="min-w-0 flex-1">
                              <span
                                class="block truncate font-medium"
                                title={entry().title ?? t("common.untitled")}
                              >
                                {entry().title ?? t("common.untitled")}
                              </span>
                              <span class="block text-xs text-muted">
                                {modelName(entry().modelApiId)}
                              </span>
                            </span>
                            <SummaryStatus entry={entry()} />
                            <IconButton
                              icon="pencil"
                              variant="ghost"
                              size="sm"
                              label={t("referenceField.edit", {
                                title: entry().title ?? t("common.entry"),
                              })}
                              onClick={() => {
                                const model = workspace().snapshot.models.find(
                                  (candidate) => candidate.apiId === entry().modelApiId,
                                );
                                if (model) setEditing({ model, entryId: entry().id });
                              }}
                            />
                          </>
                        )}
                      </Show>
                      <Show when={props.field.list}>
                        <span class="flex items-center opacity-0 transition-opacity group-hover/row:opacity-100 focus-within:opacity-100">
                          <IconButton
                            icon="arrowUp"
                            variant="ghost"
                            size="sm"
                            label={t("common.moveUp")}
                            disabled={index() === 0}
                            onClick={() => move(index(), -1)}
                          />
                          <IconButton
                            icon="arrowDown"
                            variant="ghost"
                            size="sm"
                            label={t("common.moveDown")}
                            disabled={index() === ids().length - 1}
                            onClick={() => move(index(), 1)}
                          />
                        </span>
                      </Show>
                      <IconButton
                        icon="x"
                        variant="ghost"
                        size="sm"
                        label={t("referenceField.remove", {
                          title: summary()?.title ?? t("common.entry"),
                        })}
                        onClick={() => setIds(ids().filter((_, i) => i !== index()))}
                      />
                    </li>
                  );
                }}
              </For>
            </ul>
          </Show>
        </Loading>
        <Show when={canAdd()}>
          <div
            class={`flex flex-wrap items-center gap-2 px-3 py-2.5 ${
              ids().length > 0 ? "border-t border-line bg-canvas/50" : ""
            }`}
          >
            <Button size="sm" variant="outline" onClick={() => setPicking(true)}>
              <Icon name="link" class="size-3.5" />
              {props.field.list
                ? t("referenceField.addExisting")
                : t("referenceField.chooseExisting")}
            </Button>
            <Show
              when={allowedModels().length > 1}
              fallback={
                <Show when={allowedModels()[0]}>
                  {(model) => (
                    <Button
                      size="sm"
                      variant="ghost"
                      onClick={() => setEditing({ model: model(), entryId: null })}
                    >
                      <Icon name="plus" class="size-3.5" />
                      {t("referenceField.create", { displayName: model().displayName })}
                    </Button>
                  )}
                </Show>
              }
            >
              <Menu
                onAction={(modelId) => {
                  const model = allowedModels().find((candidate) => candidate.id === modelId);
                  if (model) setEditing({ model, entryId: null });
                }}
              >
                <MenuTrigger data-variant="ghost" data-size="sm">
                  <Icon name="plus" class="size-3.5" />
                  {t("referenceField.createNew")}
                </MenuTrigger>
                <MenuContent align="start">
                  <For each={allowedModels()}>
                    {(model) => <MenuItem value={model.id}>{model.displayName}</MenuItem>}
                  </For>
                </MenuContent>
              </Menu>
            </Show>
            <Show when={ids().length === 0}>
              <span class="ms-auto text-xs text-muted">{t("referenceField.nothingLinkedYet")}</span>
            </Show>
          </div>
        </Show>
      </div>
      <FieldFooter id={props.name} description={props.description} error={props.error} />
      <EntryPicker
        open={picking()}
        onOpenChange={setPicking}
        title={t("referenceField.choose", { label: props.label })}
        modelIds={props.field.config?.allowedModelIds ?? []}
        locale={props.locale}
        multiple={props.field.list}
        excludeIds={ids()}
        onPick={add}
        suggestFor={props.entryId}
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
            onDeleted={(entryId) => setIds(ids().filter((id) => id !== entryId))}
          />
        )}
      </Show>
    </fieldset>
  );
}
