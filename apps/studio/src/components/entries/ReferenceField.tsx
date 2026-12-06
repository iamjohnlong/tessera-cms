import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import type { FieldDef, ModelDef } from "@tessera/core";
import { Button } from "@tessera/ui";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/solid/menu";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { EntryDrawer } from "./EntryDrawer";
import { EntryPicker, StageBadges, useModelName } from "./EntryPicker";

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
  const errorId = () => `${props.name}-error`;

  return (
    <fieldset
      class="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0"
      aria-describedby={props.error ? errorId() : undefined}
    >
      <legend class="mb-1.5 p-0 text-sm font-medium">
        {props.label}
        <Show when={props.required}>
          <span class="text-red-600" aria-hidden="true">
            {" "}
            *
          </span>
        </Show>
      </legend>
      <Loading fallback={<Spinner />}>
        <Show when={ids().length > 0}>
          <ul
            class="flex flex-col divide-y divide-line rounded-lg border border-line"
            aria-label={props.label}
          >
            <For each={ids()}>
              {(id, index) => {
                const summary = () => summaries.data[index()] ?? null;
                return (
                  <li class="flex items-center gap-3 px-3 py-2 text-sm">
                    <Show
                      when={summary()}
                      fallback={
                        <span class="min-w-0 flex-1 text-muted">
                          Missing entry <code class="text-xs">{id}</code>
                        </span>
                      }
                    >
                      {(entry) => (
                        <>
                          <span class="min-w-0 flex-1">
                            <span class="block truncate font-medium">
                              {entry().title ?? "Untitled"}
                            </span>
                            <span class="block text-xs text-muted">
                              {modelName(entry().modelApiId)}
                            </span>
                          </span>
                          <StageBadges stages={entry().documentInStages} />
                          <Button
                            variant="outline"
                            aria-label={`Edit ${entry().title ?? "entry"}`}
                            onClick={() => {
                              const model = workspace().snapshot.models.find(
                                (candidate) => candidate.apiId === entry().modelApiId,
                              );
                              if (model) setEditing({ model, entryId: entry().id });
                            }}
                          >
                            Edit
                          </Button>
                        </>
                      )}
                    </Show>
                    <Show when={props.field.list}>
                      <Button
                        variant="outline"
                        aria-label="Move up"
                        disabled={index() === 0}
                        onClick={() => move(index(), -1)}
                      >
                        ↑
                      </Button>
                      <Button
                        variant="outline"
                        aria-label="Move down"
                        disabled={index() === ids().length - 1}
                        onClick={() => move(index(), 1)}
                      >
                        ↓
                      </Button>
                    </Show>
                    <Button
                      variant="outline"
                      aria-label={`Remove ${summary()?.title ?? "entry"}`}
                      onClick={() => setIds(ids().filter((_, i) => i !== index()))}
                    >
                      Remove
                    </Button>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
      </Loading>
      <Show when={canAdd()}>
        <div class="flex flex-wrap gap-2">
          <Button variant="outline" onClick={() => setPicking(true)}>
            {props.field.list ? "Add existing" : "Choose existing"}
          </Button>
          <Show
            when={allowedModels().length > 1}
            fallback={
              <Show when={allowedModels()[0]}>
                {(model) => (
                  <Button
                    variant="outline"
                    onClick={() => setEditing({ model: model(), entryId: null })}
                  >
                    Create {model().displayName}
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
              <MenuTrigger>Create new</MenuTrigger>
              <MenuContent align="start">
                <For each={allowedModels()}>
                  {(model) => <MenuItem value={model.id}>{model.displayName}</MenuItem>}
                </For>
              </MenuContent>
            </Menu>
          </Show>
        </div>
      </Show>
      <Show when={props.description}>
        <p class="m-0 text-xs text-muted">{props.description}</p>
      </Show>
      <Show when={props.error}>
        <p id={errorId()} role="alert" class="m-0 text-xs text-red-600">
          {props.error}
        </p>
      </Show>
      <EntryPicker
        open={picking()}
        onOpenChange={setPicking}
        title={`Choose ${props.label}`}
        modelIds={props.field.config?.allowedModelIds ?? []}
        locale={props.locale}
        multiple={props.field.list}
        excludeIds={ids()}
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
            onDeleted={(entryId) => setIds(ids().filter((id) => id !== entryId))}
          />
        )}
      </Show>
    </fieldset>
  );
}
