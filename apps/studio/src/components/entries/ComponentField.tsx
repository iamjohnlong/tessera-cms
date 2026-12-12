import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import type { FieldDef, ModelDef } from "@tessera-cms/core";
import { Badge, Button, Icon, IconButton, TextAreaField, TextField } from "@tessera-cms/ui";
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
import { createMemo, createSignal, For, Loading, Show, useContext } from "solid-js";
import { AssetPicker } from "~/components/assets/AssetField";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { ASSISTED_TYPES, AssistMenu } from "./AssistMenu";
import { BlockLocaleContext, PerLocaleBlocks } from "./blockLocales";
import { createConditionalField, formConditionStates } from "./conditions";
import { countErrors, type FieldPanel, FieldSection, fieldPanels } from "./FieldGroups";
import { FieldFooter, FieldHeading, FieldInput, FieldName } from "./FieldInput";
import {
  type BlockValue,
  blockSummary,
  blockValuesOf,
  componentByApiId,
  type FormValues,
  initialData,
  newBlock,
  renewBlock,
  toData,
  toFormValue,
} from "./formValues";

type Preset = FunctionReturnType<typeof api.presets.list>[number];

/**
 * Edits a component field. A single component is one block; a list is a stack of blocks (a
 * page builder when several components are allowed) that can be added from blank components
 * or presets, collapsed, reordered by dragging or with the arrows, duplicated, and saved as
 * presets. Blocks keep their item ids through every edit; duplicates and presets get new ones.
 *
 * Locales (docs/LOCALIZATION.md, blockLocales.ts): the blocks of a shared field are the same in
 * every locale, and its localized inner fields hold a value per locale, shown as "Fallback"
 * while the locale has none of its own and reset to the fallback locale's value on request. A
 * localized field has blocks per locale: while a locale has none, it offers the fallback
 * locale's blocks to copy.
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
  /** The field's actions, beside its label. */
  addon?: JSX.Element;
  /** A localized field showing the fallback locale's blocks: this locale has none. */
  inherited?: boolean | undefined;
}) {
  const workspace = useWorkspace();
  const locales = useContext(BlockLocaleContext);
  const insidePerLocale = useContext(PerLocaleBlocks);
  /** Each locale has blocks of its own here: a localized field, or one inside such a field. */
  const perLocale = () => insidePerLocale || props.field.localized;
  /** The locale side of shared blocks, whose localized inner fields hold a value per locale. */
  const shared = () => (perLocale() ? null : locales);
  const topLevel = () => !/[.[]/.test(props.name);
  /** A top-level localized field without blocks of its own, whose fallback locale may have some. */
  const copiesFallback = () =>
    props.field.localized && topLevel() && locales?.fallback() ? locales : null;
  /** The fallback locale's blocks are shown, read-only; adding a block starts this locale's. */
  const showingFallback = () => Boolean(props.inherited && copiesFallback());
  const blocks = () => (showingFallback() ? [] : blockValuesOf(props.value));
  const localeName = () =>
    workspace().environment.locales.find((locale) => locale.code === props.locale)?.displayName ??
    props.locale;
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
    // New ids all the way down: a preset's content may carry some.
    const block = renewBlock(newBlock(workspace().snapshot, component, data));
    shared()?.adopt(props.field, block);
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
  // A move button that ends up disabled (its block is now first or last) drops focus: hand it to
  // the block's other move button once the list has re-rendered.
  const moveWithFocus = (from: number, to: number, button: HTMLElement) => {
    moveTo(from, to);
    requestAnimationFrame(() => {
      if (!button.matches(":disabled")) return;
      button.parentElement
        ?.querySelector<HTMLButtonElement>(`[data-move="${to < from ? "down" : "up"}"]`)
        ?.focus();
    });
  };
  const duplicate = (index: number) => {
    const block = blocks()[index];
    if (!block) return;
    // The copy's localized inner values are the locale's own: other locales start without.
    const copy = renewBlock(block);
    shared()?.adopt(props.field, copy);
    setBlocks([...blocks().slice(0, index + 1), copy, ...blocks().slice(index + 1)]);
  };
  const setInner = (id: string, apiId: string, value: unknown) =>
    setBlocks(
      blocks().map((block) =>
        block.id === id ? { ...block, data: { ...block.data, [apiId]: value } } : block,
      ),
    );
  /** A value typed into: a localized one becomes the locale's own. */
  const updateField = (id: string, field: FieldDef, value: unknown) => {
    if (field.localized) shared()?.own(id, field.apiId, value);
    setInner(id, field.apiId, value);
  };
  /** Takes the locale's own value away: the fallback locale's shows again. */
  const resetField = async (id: string, field: FieldDef) => {
    const value = await shared()?.reset(id, field.apiId);
    setInner(id, field.apiId, toFormValue(field, workspace().snapshot, value ?? null));
  };
  /**
   * The fallback locale's blocks as this locale's own, keeping their item ids (like copying to
   * locales and translating): the same block in both locales, so turning the field shared
   * again keeps this locale's text. Ids are unique within one locale's value.
   */
  const copyBlocks = (copies: BlockValue[]) => {
    if (copies.length === 0) {
      toast(
        t("componentField.hasNoBlocksHere", {
          name: copiesFallback()?.fallback()?.name ?? t("componentField.theFallbackLocale"),
        }),
      );
      return;
    }
    setBlocks(copies);
    toast(t("componentField.copied", { count: copies.length }), {
      description: t("componentField.fromEditThemHereWithoutChanging", {
        name: copiesFallback()?.fallback()?.name,
      }),
    });
  };
  const allCollapsed = () =>
    blocks().length > 0 && blocks().every((block) => collapsed()[block.id]);
  const labelId = () => `${props.name}-label`;

  return (
    <fieldset
      class="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
      aria-labelledby={labelId()}
      aria-describedby={props.error ? `${props.name}-error` : undefined}
    >
      <FieldHeading
        field={props.field}
        locale={props.locale}
        label={
          <span id={labelId()} class="text-sm font-medium">
            <FieldName field={props.field} />
          </span>
        }
        addon={
          <>
            <Show when={props.field.list && blocks().length > 1}>
              <Button
                variant="ghost"
                size="sm"
                onClick={() =>
                  setCollapsed(
                    Object.fromEntries(blocks().map((block) => [block.id, !allCollapsed()])),
                  )
                }
              >
                {allCollapsed() ? t("componentField.expandAll") : t("componentField.collapseAll")}
              </Button>
            </Show>
            {props.addon}
          </>
        }
        inherited={showingFallback()}
      />
      <Show when={shared()?.nonDefault() && topLevel()}>
        <p class="m-0 flex items-center gap-1.5 text-xs text-muted">
          <Icon name="layers" class="size-3 shrink-0" />
          {t("componentField.blocksAreSharedAcrossLocalesAdding")}
        </p>
      </Show>
      <Show when={showingFallback()}>
        <div class="flex flex-col gap-2.5 rounded-xl border border-dashed border-zinc-300 p-3 dark:border-zinc-700">
          <div class="flex flex-wrap items-center gap-x-3 gap-y-2">
            <p class="m-0 min-w-0 flex-1 text-[0.8125rem] text-muted">
              {t("componentField.noBlocksYetReadersSeeS", {
                localeName: localeName(),
                name: copiesFallback()?.fallback()?.name,
              })}
            </p>
            <Button
              size="sm"
              disabled={!locales?.canEdit()}
              onClick={() => copyBlocks(blockValuesOf(props.value))}
            >
              <Icon name="copy" class="size-3.5" />
              {t("componentField.copyBlocksFrom", { name: copiesFallback()?.fallback()?.name })}
            </Button>
          </div>
          <ol
            class="m-0 flex list-none flex-col gap-1 p-0"
            aria-label={t("componentField.in", {
              label: props.label,
              name: copiesFallback()?.fallback()?.name,
            })}
          >
            <For each={blockValuesOf(props.value)}>
              {(block) => {
                const model = () => componentByApiId(workspace().snapshot, block.component);
                return (
                  <li class="flex min-w-0 items-center gap-2 rounded-lg bg-canvas px-2.5 py-1.5 text-sm">
                    <span class="flex size-5 shrink-0 items-center justify-center rounded bg-brand-soft text-brand">
                      <Icon name="box" class="size-3" />
                    </span>
                    <span class="shrink-0 font-medium">
                      {model()?.displayName ?? block.component}
                    </span>
                    <Show when={model()}>
                      {(component) => (
                        <span
                          class="truncate text-[0.8125rem] text-muted"
                          title={blockSummary(component(), block.data)}
                        >
                          {blockSummary(component(), block.data)}
                        </span>
                      )}
                    </Show>
                  </li>
                );
              }}
            </For>
          </ol>
        </div>
      </Show>
      <Show when={!props.inherited && blocks().length === 0 ? copiesFallback() : null}>
        {(own) => (
          <Show when={own().entryId()}>
            {(entryId) => (
              <Loading fallback={null}>
                <FallbackBlocksOffer
                  entryId={entryId()}
                  field={props.field}
                  locale={own().fallback()?.code ?? ""}
                  name={own().fallback()?.name ?? ""}
                  disabled={!own().canEdit()}
                  onCopy={copyBlocks}
                />
              </Loading>
            )}
          </Show>
        )}
      </Show>
      <Show when={blocks().length > 0}>
        {/* Blocks inside per-locale blocks are the locale's too. */}
        <PerLocaleBlocks value={perLocale()}>
          <ol class="m-0 flex list-none flex-col gap-2 p-0" aria-label={props.label}>
            <For each={blocks()} keyed={(block) => block.id}>
              {(block, index) => {
                const component = () => componentByApiId(workspace().snapshot, block().component);
                const open = () => !collapsed()[block().id];
                const bodyId = () => `${pathOf(index())}-body`;
                let item: HTMLLIElement | undefined;
                return (
                  <li
                    ref={(el) => {
                      item = el;
                    }}
                    class={`overflow-clip rounded-xl border bg-surface shadow-xs transition-colors ${
                      dropIndex() === index() && dragKey() !== block().id
                        ? "border-brand ring-2 ring-brand/25"
                        : hasErrors(index())
                          ? "border-red-400 dark:border-red-500/60"
                          : "border-line"
                    } ${dragKey() === block().id ? "opacity-50" : ""}`}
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
                      const from = blocks().findIndex((candidate) => candidate.id === key);
                      if (from >= 0) moveTo(from, index());
                      setDragKey(null);
                      setDropIndex(null);
                    }}
                  >
                    <div class="flex items-center gap-1 px-1.5 py-1.5">
                      <Show when={props.field.list}>
                        <span
                          draggable="true"
                          class="cursor-grab rounded-md p-1 text-muted hover:bg-canvas hover:text-ink active:cursor-grabbing"
                          title={t("common.dragToReorder")}
                          aria-hidden="true"
                          onDragStart={(event) => {
                            event.stopPropagation();
                            event.dataTransfer?.setData("text/plain", block().id);
                            if (event.dataTransfer) event.dataTransfer.effectAllowed = "move";
                            if (item) event.dataTransfer?.setDragImage(item, 16, 16);
                            setDragKey(block().id);
                          }}
                          onDragEnd={() => {
                            setDragKey(null);
                            setDropIndex(null);
                          }}
                        >
                          <Icon name="gripVertical" class="size-3.5" />
                        </span>
                      </Show>
                      <button
                        type="button"
                        class="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-start text-sm hover:bg-canvas"
                        aria-expanded={open() ? "true" : "false"}
                        aria-controls={bodyId()}
                        onClick={() => setCollapsed({ ...collapsed(), [block().id]: open() })}
                      >
                        <Icon
                          name="chevronRight"
                          class={`size-3.5 shrink-0 text-muted transition-transform ${open() ? "rotate-90" : ""}`}
                        />
                        <span class="flex size-5 shrink-0 items-center justify-center rounded bg-brand-soft text-brand">
                          <Icon name="box" class="size-3" />
                        </span>
                        <span class="shrink-0 font-medium">
                          {component()?.displayName ?? block().component}
                        </span>
                        <Show when={component()}>
                          {(model) => (
                            <span
                              class="truncate text-[0.8125rem] text-muted"
                              title={blockSummary(model(), block().data)}
                            >
                              {blockSummary(model(), block().data)}
                            </span>
                          )}
                        </Show>
                        <Show when={hasErrors(index())}>
                          <span class="ms-auto shrink-0">
                            <Badge tone="danger">{t("componentField.hasErrors")}</Badge>
                          </span>
                        </Show>
                      </button>
                      <Show when={props.field.list}>
                        <IconButton
                          icon="arrowUp"
                          variant="ghost"
                          size="sm"
                          data-move="up"
                          label={t("componentField.moveUp", {
                            displayName: component()?.displayName ?? t("componentField.block"),
                            value: index() + 1,
                          })}
                          disabled={index() === 0}
                          onClick={(event) =>
                            moveWithFocus(index(), index() - 1, event.currentTarget)
                          }
                        />
                        <IconButton
                          icon="arrowDown"
                          variant="ghost"
                          size="sm"
                          data-move="down"
                          label={t("componentField.moveDown", {
                            displayName: component()?.displayName ?? t("componentField.block"),
                            value: index() + 1,
                          })}
                          disabled={index() === blocks().length - 1}
                          onClick={(event) =>
                            moveWithFocus(index(), index() + 1, event.currentTarget)
                          }
                        />
                      </Show>
                      <Menu>
                        <MenuTrigger
                          data-variant="ghost"
                          data-size="sm"
                          data-icon-only=""
                          aria-label={t("componentField.moreActionsFor", {
                            displayName: component()?.displayName ?? t("componentField.block"),
                            value: index() + 1,
                          })}
                        >
                          <Icon name="ellipsis" class="size-4" />
                        </MenuTrigger>
                        <MenuContent align="end">
                          <Show when={props.field.list}>
                            <MenuItem onSelect={() => duplicate(index())}>
                              {t("common.duplicate")}
                            </MenuItem>
                            <MenuItem onSelect={() => add(index() + 1)}>
                              {t("componentField.addBlockBelow")}
                            </MenuItem>
                          </Show>
                          <Show when={canSavePresets() && component()}>
                            <MenuItem onSelect={() => void presetDialog.open({ payload: block() })}>
                              {t("componentField.saveAsPreset")}
                            </MenuItem>
                          </Show>
                          <MenuSeparator />
                          <MenuItem
                            onSelect={() =>
                              setBlocks(blocks().filter((candidate) => candidate.id !== block().id))
                            }
                          >
                            {t("common.remove")}
                          </MenuItem>
                        </MenuContent>
                      </Menu>
                    </div>
                    <Show when={open()}>
                      <div
                        id={bodyId()}
                        class="flex flex-col gap-5 border-t border-line bg-canvas/40 px-4 py-4"
                      >
                        <Show
                          when={component()}
                          fallback={
                            <p class="m-0 text-sm text-muted">
                              {t("componentField.componentNoLongerExistsRemoveThis", {
                                component: block().component,
                              })}
                            </p>
                          }
                        >
                          {(model) => {
                            // Inside a block, every group is a section: tabs would nest.
                            const panel = createMemo(
                              () => fieldPanels(model(), true).panels[0] as FieldPanel,
                            );
                            // Conditional fields read the block's sibling fields (conditions.ts).
                            const states = createMemo(() =>
                              formConditionStates(model(), block().data),
                            );
                            const shows = (field: FieldDef) =>
                              states()[field.apiId]?.visible !== false;
                            const renderField = (field: FieldDef, shown: () => FieldDef) => {
                              const value = () => block().data[field.apiId];
                              // Shared blocks: a localized value may be the fallback locale's.
                              const inherited = () =>
                                field.localized &&
                                (shared()?.inherited(block().id, field.apiId, value()) ?? false);
                              const overridden = () => {
                                const current = value();
                                return (
                                  field.localized &&
                                  Boolean(shared()?.fallback()) &&
                                  !inherited() &&
                                  current !== null &&
                                  current !== undefined &&
                                  current !== "" &&
                                  !(Array.isArray(current) && current.length === 0)
                                );
                              };
                              return (
                                <div class="group/inner min-w-0">
                                  <FieldInput
                                    // Per-locale blocks: every value is the locale's, so inner
                                    // fields don't show a locale of their own.
                                    field={perLocale() ? { ...shown(), localized: false } : shown()}
                                    path={`${pathOf(index())}.${field.apiId}`}
                                    value={value()}
                                    onValueChange={(next) => updateField(block().id, field, next)}
                                    errors={props.errors}
                                    locale={props.locale}
                                    inherited={inherited()}
                                    addon={
                                      <>
                                        <Show when={overridden()}>
                                          <IconButton
                                            icon="history"
                                            variant="ghost"
                                            size="sm"
                                            label={t("componentField.resetTo", {
                                              displayName: field.displayName,
                                              name: shared()?.fallback()?.name,
                                            })}
                                            class="opacity-0 transition-opacity group-focus-within/inner:opacity-100 group-hover/inner:opacity-100 focus-visible:opacity-100"
                                            onClick={() => void resetField(block().id, field)}
                                          />
                                        </Show>
                                        {/* AI Assist on the block's text, in this locale. */}
                                        <Show
                                          when={ASSISTED_TYPES[field.type] && locales?.canEdit()}
                                        >
                                          <AssistMenu
                                            model={model()}
                                            field={field}
                                            value={value()}
                                            values={() => block().data}
                                            locale={props.locale}
                                            onUse={(text) => updateField(block().id, field, text)}
                                          />
                                        </Show>
                                      </>
                                    }
                                  />
                                </div>
                              );
                            };
                            return (
                              <Show
                                when={model().fields.length > 0}
                                fallback={
                                  <p class="m-0 text-sm text-muted">
                                    {t("componentField.thisComponentHasNoFields")}
                                  </p>
                                }
                              >
                                <For each={panel().fields.filter(shows)}>
                                  {(field) =>
                                    renderField(field, createConditionalField(field, states))
                                  }
                                </For>
                                <For each={panel().sections}>
                                  {(section) => (
                                    <FieldSection
                                      group={section.group}
                                      nested
                                      errors={countErrors(
                                        props.errors,
                                        section.fields,
                                        `${pathOf(index())}.`,
                                      )}
                                    >
                                      <For each={section.fields.filter(shows)}>
                                        {(field) =>
                                          renderField(field, createConditionalField(field, states))
                                        }
                                      </For>
                                    </FieldSection>
                                  )}
                                </For>
                              </Show>
                            );
                          }}
                        </Show>
                      </div>
                    </Show>
                  </li>
                );
              }}
            </For>
          </ol>
        </PerLocaleBlocks>
      </Show>
      <Show when={props.field.list || blocks().length === 0}>
        <button
          type="button"
          disabled={allowed().length === 0}
          class={`flex items-center justify-center gap-2 rounded-lg border border-dashed px-3 text-[0.8125rem] text-muted transition-colors hover:border-brand hover:bg-brand-soft hover:text-ink disabled:pointer-events-none disabled:opacity-50 ${
            blocks().length === 0 ? "py-5" : "py-2"
          } ${props.error ? "border-red-400 dark:border-red-500/60" : "border-zinc-300 dark:border-zinc-700"}`}
          onClick={() => add(blocks().length)}
        >
          <Icon name="plus" class="size-4" />
          {props.field.list
            ? t("componentField.addBlock")
            : t("componentField.add", {
                value:
                  allowed().length === 1
                    ? allowed()[0]?.displayName
                    : t("componentField.component"),
              })}
        </button>
      </Show>
      <FieldFooter id={props.name} description={props.description} error={props.error} />
      <BlockPicker
        controller={picker}
        title={
          props.field.list
            ? t("componentField.addABlockTo", { label: props.label })
            : t("componentField.choose", { label: props.label })
        }
        components={allowed()}
        presets={allowedPresets()}
        onPick={(at, component, data) => insert(at ?? blocks().length, component, data)}
      />
      <SavePresetDialog controller={presetDialog} />
    </fieldset>
  );
}

/**
 * A localized field without blocks in this locale: when its fallback locale's draft has some,
 * offers to copy them (as this locale's own, keeping their item ids).
 */
function FallbackBlocksOffer(props: {
  entryId: Id<"entries">;
  field: FieldDef;
  /** The fallback locale's code and name. */
  locale: string;
  name: string;
  disabled: boolean;
  onCopy: (blocks: BlockValue[]) => void;
}) {
  const workspace = useWorkspace();
  const draft = useQuery(() =>
    convexQuery(api.entries.get, { entryId: props.entryId, stage: "DRAFT", locale: props.locale }),
  );
  const fallbackBlocks = () =>
    blockValuesOf(
      toFormValue(props.field, workspace().snapshot, draft.data?.data[props.field.apiId] ?? null),
    );
  return (
    <Show when={fallbackBlocks().length > 0}>
      <div class="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-dashed border-zinc-300 px-3 py-2 dark:border-zinc-700">
        <p class="m-0 min-w-0 flex-1 text-[0.8125rem] text-muted">
          {t("componentField.hasHere", { name: props.name, count: fallbackBlocks().length })}
        </p>
        <Button size="sm" disabled={props.disabled} onClick={() => props.onCopy(fallbackBlocks())}>
          <Icon name="copy" class="size-3.5" />
          {t("componentField.copyBlocksFrom", { name: props.name })}
        </Button>
      </div>
    </Show>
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
      <DialogContent<number> class="w-full max-w-3xl">
        {(state) => {
          const pick = (component: ModelDef, data: FormValues) => {
            props.onPick(state.payload, component, data);
            props.controller.close();
          };
          return (
            <div class="flex flex-col gap-4">
              <DialogTitle class="text-lg font-semibold">{props.title}</DialogTitle>
              <DialogDescription class="text-sm text-muted">
                {t("componentField.startFromABlankComponentOr")}
              </DialogDescription>
              <section class="flex flex-col gap-2" aria-label={t("common.components")}>
                <h3 class="m-0 text-sm font-semibold">{t("common.components")}</h3>
                <ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3">
                  <For each={props.components}>
                    {(component) => (
                      <li>
                        <button
                          type="button"
                          class="flex h-full w-full flex-col gap-1 rounded-lg border border-line p-3 text-start text-sm transition-colors hover:border-brand hover:bg-brand-soft"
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
                <section class="flex flex-col gap-2" aria-label={t("componentField.presets")}>
                  <h3 class="m-0 text-sm font-semibold">{t("componentField.presets")}</h3>
                  <ul class="m-0 grid list-none grid-cols-2 gap-3 p-0 sm:grid-cols-3">
                    <For each={props.presets}>
                      {(preset) => (
                        <Show when={componentOf(preset)}>
                          {(component) => (
                            <li class="group relative">
                              <button
                                type="button"
                                class="flex h-full w-full flex-col overflow-hidden rounded-lg border border-line text-start text-sm transition-colors hover:border-brand"
                                aria-label={t("componentField.preset", {
                                  name: preset.name,
                                  displayName: component().displayName,
                                })}
                                onClick={() => pick(component(), preset.data)}
                              >
                                <Show
                                  when={preset.imageUrl}
                                  fallback={
                                    <span class="flex aspect-video w-full items-center justify-center bg-canvas text-muted">
                                      <Icon name="layoutGrid" class="size-6" />
                                    </span>
                                  }
                                >
                                  {(url) => (
                                    <img
                                      src={url()}
                                      alt=""
                                      class="aspect-video w-full bg-canvas object-cover"
                                    />
                                  )}
                                </Show>
                                <span class="flex flex-col gap-1 p-2">
                                  <span class="flex items-center gap-2">
                                    <span class="truncate font-medium" title={preset.name}>
                                      {preset.name}
                                    </span>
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
                                  class="absolute top-1 end-1 hidden rounded-md bg-surface/90 px-1.5 py-0.5 text-xs text-red-600 shadow-sm group-focus-within:block group-hover:block dark:text-red-400"
                                  aria-label={t("componentField.deletePreset", {
                                    name: preset.name,
                                  })}
                                  onClick={() =>
                                    void removePreset({ presetId: preset._id })
                                      .then(() =>
                                        toast(t("componentField.presetDeleted"), {
                                          description: preset.name,
                                        }),
                                      )
                                      .catch((error) =>
                                        toast(t("componentField.couldntDeleteThePreset"), {
                                          description: toAppError(error).message,
                                        }),
                                      )
                                  }
                                >
                                  {t("common.delete")}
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
                <DialogClose>{t("common.cancel")}</DialogClose>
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
      setErrors({ name: t("componentField.fixTheBlocksJsonFieldsFirst") });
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
      toast(t("componentField.presetSaved"), {
        description: t("componentField.isOfferedWhenAddingBlocks", {
          name: name(),
          displayName: model.displayName,
        }),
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
        {t("componentField.saveAsAPreset", {
          displayName: component()?.displayName ?? t("componentField.block"),
        })}
      </DialogTitle>
      <DialogDescription class="text-sm text-muted">
        {t("componentField.editorsCanThenAddABlock")}
      </DialogDescription>
      <TextField
        label={t("common.name")}
        value={name()}
        error={errors().name}
        onValueChange={setName}
      />
      <TextAreaField
        label={t("common.description")}
        value={description()}
        error={errors().description}
        onValueChange={setDescription}
      />
      <div class="flex flex-col gap-1.5">
        <span class="text-sm font-medium">{t("componentField.picture")}</span>
        <div class="flex items-center gap-3">
          <Show
            when={imageId()}
            fallback={
              <span class="text-sm text-muted">
                {t("componentField.optionalAnImageShowingTheBlock")}
              </span>
            }
          >
            {(assetId) => (
              <Loading fallback={<span class="h-16 w-28 rounded border border-line" />}>
                <PresetImage assetId={assetId()} />
              </Loading>
            )}
          </Show>
          <Button variant="outline" onClick={() => setPicking(true)}>
            {imageId() ? t("common.change") : t("componentField.chooseImage")}
          </Button>
          <Show when={imageId()}>
            <Button variant="outline" onClick={() => setImageId(null)}>
              {t("common.remove")}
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
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Button variant="solid" disabled={saving()} onClick={() => void save()}>
          {t("componentField.savePreset")}
        </Button>
      </div>
      <AssetPicker
        open={picking()}
        onOpenChange={setPicking}
        title={t("componentField.chooseAPicture")}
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
