import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import type { FieldDef, ModelDef } from "@tessera/core";
import { Badge, Button, Icon, TextAreaField, TextField } from "@tessera/ui";
import {
  createDialogController,
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  type DialogController,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { AssetPicker } from "~/components/assets/AssetField";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { FieldInput } from "./FieldInput";
import {
  type BlockValue,
  blockSummary,
  blockValuesOf,
  componentByApiId,
  type FormValues,
  initialData,
  newBlock,
  toData,
} from "./formValues";

type Preset = FunctionReturnType<typeof api.presets.list>[number];

/**
 * Edits a component field. A single component is one block; a list is a stack of blocks (a
 * page builder when several components are allowed) that can be added from blank components
 * or presets, collapsed, reordered by dragging or with the arrows, duplicated, and saved as
 * presets.
 */
export function ComponentField(props: {
  label: string;
  name: string;
  description?: string | undefined;
  error?: string | undefined;
  required: boolean;
  field: FieldDef;
  errors: FormErrors;
  locale: string;
  value: unknown;
  onValueChange: (value: BlockValue | BlockValue[] | null) => void;
}) {
  const workspace = useWorkspace();
  const blocks = () => blockValuesOf(props.value);
  const allowed = () =>
    (props.field.config?.allowedComponentIds ?? []).flatMap((id) => {
      const model = workspace().snapshot.models.find((candidate) => candidate.id === id);
      return model ? [model] : [];
    });
  const presets = useQuery(() =>
    convexQuery(api.presets.list, { environmentId: workspace().environment._id }),
  );
  const allowedPresets = () =>
    (presets.data ?? []).filter((preset) =>
      allowed().some((component) => component.apiId === preset.component),
    );
  const canSavePresets = () => workspace().permissions.includes("content:create");

  const [collapsed, setCollapsed] = createSignal<Record<string, boolean>>({});
  // Dialogs opened from a block's menu need controllers: the payload is where the picker
  // inserts, and the block a preset is saved from.
  const picker = createDialogController<number>();
  const presetDialog = createDialogController<BlockValue>();
  const [dragKey, setDragKey] = createSignal<string | null>(null);
  const [dropIndex, setDropIndex] = createSignal<number | null>(null);

  const setBlocks = (next: BlockValue[]) =>
    props.onValueChange(props.field.list ? next : (next[0] ?? null));
  const pathOf = (index: number) => (props.field.list ? `${props.name}[${index}]` : props.name);
  const hasErrors = (index: number) => {
    const path = pathOf(index);
    return Object.keys(props.errors).some((key) => key.startsWith(`${path}.`));
  };

  const insert = (at: number, component: ModelDef, data: FormValues) => {
    const block = newBlock(workspace().snapshot, component, data);
    setBlocks(
      props.field.list ? [...blocks().slice(0, at), block, ...blocks().slice(at)] : [block],
    );
  };
  const add = (at: number) => {
    const [only] = allowed();
    if (allowed().length === 1 && only && allowedPresets().length === 0) {
      insert(at, only, initialData(only));
    } else {
      void picker.open({ payload: at });
    }
  };
  const moveTo = (from: number, to: number) => {
    const next = [...blocks()];
    const [block] = next.splice(from, 1);
    if (!block || to < 0 || to > next.length) return;
    next.splice(to, 0, block);
    setBlocks(next);
  };
  const duplicate = (index: number) => {
    const block = blocks()[index];
    const component = block && componentByApiId(workspace().snapshot, block.component);
    if (!block || !component) return;
    const result = toData(component, workspace().snapshot, block.data);
    if ("errors" in result) {
      toast("Fix the block's JSON fields before duplicating it");
      return;
    }
    const copy = newBlock(workspace().snapshot, component, result.data);
    setBlocks([...blocks().slice(0, index + 1), copy, ...blocks().slice(index + 1)]);
  };
  const updateField = (key: string, apiId: string, value: unknown) =>
    setBlocks(
      blocks().map((block) =>
        block.key === key ? { ...block, data: { ...block.data, [apiId]: value } } : block,
      ),
    );
  const allCollapsed = () =>
    blocks().length > 0 && blocks().every((block) => collapsed()[block.key]);
  const errorId = () => `${props.name}-error`;

  return (
    <fieldset
      class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
      aria-describedby={props.error ? errorId() : undefined}
    >
      <div class="flex items-center justify-between gap-2">
        <legend class="float-left p-0 text-sm font-medium">
          {props.label}
          <Show when={props.required}>
            <span class="text-red-600" aria-hidden="true">
              {" "}
              *
            </span>
          </Show>
        </legend>
        <Show when={props.field.list && blocks().length > 1}>
          <button
            type="button"
            class="text-xs text-muted hover:text-fg"
            onClick={() =>
              setCollapsed(
                Object.fromEntries(blocks().map((block) => [block.key, !allCollapsed()])),
              )
            }
          >
            {allCollapsed() ? "Expand all" : "Collapse all"}
          </button>
        </Show>
      </div>
      <Show when={blocks().length > 0}>
        <ol class="m-0 flex list-none flex-col gap-2 p-0" aria-label={props.label}>
          <For each={blocks()} keyed={(block) => block.key}>
            {(block, index) => {
              const component = () => componentByApiId(workspace().snapshot, block().component);
              const open = () => !collapsed()[block().key];
              const bodyId = () => `${pathOf(index())}-body`;
              let item: HTMLLIElement | undefined;
              return (
                <li
                  ref={(el) => {
                    item = el;
                  }}
                  class={`rounded-lg border bg-white dark:bg-slate-950 ${
                    dropIndex() === index() && dragKey() !== block().key
                      ? "border-indigo-500 ring-2 ring-indigo-500/30"
                      : hasErrors(index())
                        ? "border-red-400"
                        : "border-line"
                  } ${dragKey() === block().key ? "opacity-50" : ""}`}
                  onDragOver={(event) => {
                    if (dragKey() === null) return;
                    event.preventDefault();
                    event.stopPropagation();
                    setDropIndex(index());
                  }}
                  onDrop={(event) => {
                    const key = dragKey();
                    if (key === null) return;
                    event.preventDefault();
                    event.stopPropagation();
                    const from = blocks().findIndex((candidate) => candidate.key === key);
                    if (from >= 0) moveTo(from, index());
                    setDragKey(null);
                    setDropIndex(null);
                  }}
                >
                  <div class="flex items-center gap-1 px-2 py-1.5">
                    <Show when={props.field.list}>
                      <span
                        draggable="true"
                        class="cursor-grab rounded p-1 text-muted hover:bg-slate-100 active:cursor-grabbing dark:hover:bg-slate-800"
                        title="Drag to reorder"
                        aria-hidden="true"
                        onDragStart={(event) => {
                          event.stopPropagation();
                          event.dataTransfer?.setData("text/plain", block().key);
                          if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
                          if (item) event.dataTransfer?.setDragImage(item, 16, 16);
                          setDragKey(block().key);
                        }}
                        onDragEnd={() => {
                          setDragKey(null);
                          setDropIndex(null);
                        }}
                      >
                        <Icon name="gripVertical" class="size-4" />
                      </span>
                    </Show>
                    <button
                      type="button"
                      class="flex min-w-0 flex-1 items-center gap-2 rounded px-1 py-1 text-left text-sm hover:bg-slate-50 dark:hover:bg-slate-900"
                      aria-expanded={open() ? "true" : "false"}
                      aria-controls={bodyId()}
                      onClick={() => setCollapsed({ ...collapsed(), [block().key]: open() })}
                    >
                      <Icon
                        name="chevronRight"
                        class={`size-4 shrink-0 text-muted transition-transform ${open() ? "rotate-90" : ""}`}
                      />
                      <Badge tone="info">{component()?.displayName ?? block().component}</Badge>
                      <Show when={component()}>
                        {(model) => (
                          <span class="truncate text-muted">
                            {blockSummary(model(), block().data)}
                          </span>
                        )}
                      </Show>
                      <Show when={hasErrors(index())}>
                        <span class="ml-auto shrink-0 text-xs text-red-600">Has errors</span>
                      </Show>
                    </button>
                    <Show when={props.field.list}>
                      <Button
                        variant="outline"
                        aria-label={`Move ${component()?.displayName ?? "block"} ${index() + 1} up`}
                        disabled={index() === 0}
                        onClick={() => moveTo(index(), index() - 1)}
                      >
                        ↑
                      </Button>
                      <Button
                        variant="outline"
                        aria-label={`Move ${component()?.displayName ?? "block"} ${index() + 1} down`}
                        disabled={index() === blocks().length - 1}
                        onClick={() => moveTo(index(), index() + 1)}
                      >
                        ↓
                      </Button>
                    </Show>
                    <Menu>
                      <MenuTrigger
                        aria-label={`More actions for ${component()?.displayName ?? "block"} ${index() + 1}`}
                      >
                        <Icon name="ellipsis" class="size-4" />
                      </MenuTrigger>
                      <MenuContent align="end">
                        <Show when={props.field.list}>
                          <MenuItem onSelect={() => duplicate(index())}>Duplicate</MenuItem>
                          <MenuItem onSelect={() => add(index() + 1)}>Add block below</MenuItem>
                        </Show>
                        <Show when={canSavePresets() && component()}>
                          <MenuItem onSelect={() => void presetDialog.open({ payload: block() })}>
                            Save as preset…
                          </MenuItem>
                        </Show>
                        <MenuSeparator />
                        <MenuItem
                          onSelect={() =>
                            setBlocks(blocks().filter((candidate) => candidate.key !== block().key))
                          }
                        >
                          Remove
                        </MenuItem>
                      </MenuContent>
                    </Menu>
                  </div>
                  <Show when={open()}>
                    <div id={bodyId()} class="flex flex-col gap-4 border-t border-line p-4">
                      <Show
                        when={component()}
                        fallback={
                          <p class="m-0 text-sm text-muted">
                            Component "{block().component}" no longer exists. Remove this block.
                          </p>
                        }
                      >
                        {(model) => (
                          <For
                            each={model().fields}
                            fallback={
                              <p class="m-0 text-sm text-muted">This component has no fields.</p>
                            }
                          >
                            {(field) => (
                              <FieldInput
                                field={field}
                                path={`${pathOf(index())}.${field.apiId}`}
                                value={block().data[field.apiId]}
                                onValueChange={(value) =>
                                  updateField(block().key, field.apiId, value)
                                }
                                errors={props.errors}
                                locale={props.locale}
                              />
                            )}
                          </For>
                        )}
                      </Show>
                    </div>
                  </Show>
                </li>
              );
            }}
          </For>
        </ol>
      </Show>
      <Show when={props.field.list || blocks().length === 0}>
        <div>
          <Button
            variant="outline"
            disabled={allowed().length === 0}
            onClick={() => add(blocks().length)}
          >
            <Icon name="plus" class="size-4" />
            {props.field.list
              ? "Add block"
              : `Add ${allowed().length === 1 ? allowed()[0]?.displayName : "component"}`}
          </Button>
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
      <BlockPicker
        controller={picker}
        title={props.field.list ? `Add a block to ${props.label}` : `Choose ${props.label}`}
        components={allowed()}
        presets={allowedPresets()}
        onPick={(at, component, data) => insert(at ?? blocks().length, component, data)}
      />
      <SavePresetDialog controller={presetDialog} />
    </fieldset>
  );
}

/** Chooses what to add: a blank component, or one of its presets. */
function BlockPicker(props: {
  controller: DialogController<number>;
  title: string;
  components: ModelDef[];
  presets: Preset[];
  /** `at` is where to insert, from the payload the picker was opened with. */
  onPick: (at: number | undefined, component: ModelDef, data: FormValues) => void;
}) {
  const workspace = useWorkspace();
  const removePreset = useConvexMutation(api.presets.remove);
  const componentOf = (preset: Preset) =>
    props.components.find((component) => component.apiId === preset.component);

  return (
    <Dialog controller={props.controller}>
      <DialogBackdrop />
      <DialogContent<number> class="max-h-[90dvh] w-full max-w-3xl overflow-y-auto">
        {(state) => {
          const pick = (component: ModelDef, data: FormValues) => {
            props.onPick(state.payload, component, data);
            props.controller.close();
          };
          return (
            <div class="flex flex-col gap-4">
              <DialogTitle class="text-lg font-semibold">{props.title}</DialogTitle>
              <DialogDescription class="text-sm text-muted">
                Start from a blank component, or from a preset with content filled in.
              </DialogDescription>
              <section class="flex flex-col gap-2" aria-label="Components">
                <h3 class="m-0 text-sm font-semibold">Components</h3>
                <ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3">
                  <For each={props.components}>
                    {(component) => (
                      <li>
                        <button
                          type="button"
                          class="flex h-full w-full flex-col gap-1 rounded-lg border border-line p-3 text-left text-sm hover:border-indigo-500 hover:bg-indigo-50 dark:hover:bg-indigo-950/40"
                          onClick={() => pick(component, initialData(component))}
                        >
                          <span class="font-medium">{component.displayName}</span>
                          <span class="text-xs text-muted">
                            {component.description ??
                              component.fields.map((field) => field.displayName).join(", ")}
                          </span>
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              </section>
              <Show when={props.presets.length > 0}>
                <section class="flex flex-col gap-2" aria-label="Presets">
                  <h3 class="m-0 text-sm font-semibold">Presets</h3>
                  <ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3">
                    <For each={props.presets}>
                      {(preset) => (
                        <Show when={componentOf(preset)}>
                          {(component) => (
                            <li class="group relative">
                              <button
                                type="button"
                                class="flex h-full w-full flex-col overflow-hidden rounded-lg border border-line text-left text-sm hover:border-indigo-500"
                                aria-label={`${preset.name} (${component().displayName} preset)`}
                                onClick={() => pick(component(), preset.data)}
                              >
                                <Show
                                  when={preset.imageUrl}
                                  fallback={
                                    <span class="flex aspect-video w-full items-center justify-center bg-slate-50 text-muted dark:bg-slate-900">
                                      <Icon name="layoutGrid" class="size-6" />
                                    </span>
                                  }
                                >
                                  {(url) => (
                                    <img
                                      src={url()}
                                      alt=""
                                      class="aspect-video w-full bg-slate-50 object-cover dark:bg-slate-900"
                                    />
                                  )}
                                </Show>
                                <span class="flex flex-col gap-1 p-2">
                                  <span class="flex items-center gap-2">
                                    <span class="truncate font-medium">{preset.name}</span>
                                    <Badge tone="info">{component().displayName}</Badge>
                                  </span>
                                  <Show when={preset.description}>
                                    <span class="line-clamp-2 text-xs text-muted">
                                      {preset.description}
                                    </span>
                                  </Show>
                                </span>
                              </button>
                              <Show when={workspace().permissions.includes("content:create")}>
                                <button
                                  type="button"
                                  class="absolute top-1 right-1 hidden rounded bg-white/90 px-1.5 py-0.5 text-xs text-red-600 shadow group-focus-within:block group-hover:block dark:bg-slate-900/90"
                                  aria-label={`Delete preset ${preset.name}`}
                                  onClick={() =>
                                    void removePreset({ presetId: preset._id })
                                      .then(() =>
                                        toast("Preset deleted", { description: preset.name }),
                                      )
                                      .catch((error) =>
                                        toast("Couldn't delete the preset", {
                                          description: toAppError(error).message,
                                        }),
                                      )
                                  }
                                >
                                  Delete
                                </button>
                              </Show>
                            </li>
                          )}
                        </Show>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>
              <div class="flex justify-end">
                <DialogClose>Cancel</DialogClose>
              </div>
            </div>
          );
        }}
      </DialogContent>
    </Dialog>
  );
}

/** Saves a block's current content as a preset of its component. */
function SavePresetDialog(props: { controller: DialogController<BlockValue> }) {
  return (
    <Dialog controller={props.controller}>
      <DialogBackdrop />
      <DialogContent<BlockValue> class="w-full max-w-lg">
        {(state) => (
          <Show when={state.payload} keyed>
            {(block) => <SavePresetForm block={block} onClose={() => props.controller.close()} />}
          </Show>
        )}
      </DialogContent>
    </Dialog>
  );
}

function SavePresetForm(props: { block: BlockValue; onClose: () => void }) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.presets.create);
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [imageId, setImageId] = createSignal<string | null>(null);
  const [picking, setPicking] = createSignal(false);
  const [errors, setErrors] = createSignal<FormErrors>({});
  const [saving, setSaving] = createSignal(false);
  const component = () => componentByApiId(workspace().snapshot, props.block.component);

  const save = async () => {
    const model = component();
    if (!model) return;
    const result = toData(model, workspace().snapshot, props.block.data);
    if ("errors" in result) {
      setErrors({ name: "Fix the block's JSON fields first" });
      return;
    }
    setSaving(true);
    try {
      const assetId = imageId();
      await create({
        environmentId: workspace().environment._id,
        component: model.apiId,
        name: name(),
        ...(description().trim() ? { description: description() } : {}),
        ...(assetId ? { imageAssetId: assetId } : {}),
        data: result.data,
      });
      toast("Preset saved", {
        description: `${name()} is offered when adding ${model.displayName} blocks.`,
      });
      props.onClose();
    } catch (error) {
      const appError = toAppError(error);
      const fieldErrors = fieldErrorsOf(appError);
      setErrors(Object.keys(fieldErrors).length > 0 ? fieldErrors : { name: appError.message });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div class="flex flex-col gap-4">
      <DialogTitle class="text-lg font-semibold">
        Save {component()?.displayName ?? "block"} as a preset
      </DialogTitle>
      <DialogDescription class="text-sm text-muted">
        Editors can then add a block with this content already filled in.
      </DialogDescription>
      <TextField label="Name" value={name()} error={errors().name} onValueChange={setName} />
      <TextAreaField
        label="Description"
        value={description()}
        error={errors().description}
        onValueChange={setDescription}
      />
      <div class="flex flex-col gap-1.5">
        <span class="text-sm font-medium">Picture</span>
        <div class="flex items-center gap-3">
          <Show
            when={imageId()}
            fallback={<span class="text-sm text-muted">Optional: an image showing the block.</span>}
          >
            {(assetId) => (
              <Loading fallback={<span class="h-16 w-28 rounded border border-line" />}>
                <PresetImage assetId={assetId()} />
              </Loading>
            )}
          </Show>
          <Button variant="outline" onClick={() => setPicking(true)}>
            {imageId() ? "Change" : "Choose image"}
          </Button>
          <Show when={imageId()}>
            <Button variant="outline" onClick={() => setImageId(null)}>
              Remove
            </Button>
          </Show>
        </div>
        <Show when={errors().imageAssetId}>
          <p role="alert" class="m-0 text-xs text-red-600">
            {errors().imageAssetId}
          </p>
        </Show>
      </div>
      <div class="flex justify-end gap-2">
        <DialogClose>Cancel</DialogClose>
        <Button variant="solid" disabled={saving()} onClick={() => void save()}>
          Save preset
        </Button>
      </div>
      <AssetPicker
        open={picking()}
        onOpenChange={setPicking}
        title="Choose a picture"
        allowedMimeTypes={["image/*"]}
        multiple={false}
        onPick={(assetIds) => setImageId(assetIds[0] ?? null)}
      />
    </div>
  );
}

function PresetImage(props: { assetId: string }) {
  const workspace = useWorkspace();
  const assets = useQuery(() =>
    convexQuery(api.assets.getMany, {
      environmentId: workspace().environment._id,
      assetIds: [props.assetId],
    }),
  );
  return (
    <Show when={assets.data?.[0]}>
      {(asset) => (
        <img
          src={asset().url ?? undefined}
          alt={asset().fileName}
          class="h-16 w-28 rounded border border-line object-cover"
        />
      )}
    </Show>
  );
}
