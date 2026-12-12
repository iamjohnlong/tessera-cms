import type { FieldDef } from "@tessera-cms/core";
import { Button, TextField } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  type DialogController,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { createSignal, Show } from "solid-js";
import { BlockLocaleContext, PerLocaleBlocks } from "~/components/entries/blockLocales";
import { ComponentField } from "~/components/entries/ComponentField";
import {
  type BlockValue,
  blockValuesOf,
  componentByApiId,
  initialData,
  newBlock,
  toData,
} from "~/components/entries/formValues";
import { t } from "~/i18n";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";

/**
 * The dialogs the rich text editor opens for asset and component embeds (docs/RICH-TEXT.md).
 * Both edit a node's attributes; the editor writes them back into the document.
 */

/** An asset embed being edited: where it is, and its alt text and caption. */
export interface AssetEmbedEdit {
  pos: number;
  fileName: string;
  alt: string;
  caption: string;
}

/** Alt text and caption of one use of an asset; empty means "use the asset's own alt text". */
export function AssetEmbedDialog(props: {
  controller: DialogController<AssetEmbedEdit>;
  onSave: (pos: number, attrs: { alt: string | null; caption: string | null }) => void;
}) {
  return (
    <Dialog controller={props.controller}>
      <DialogBackdrop />
      <DialogContent<AssetEmbedEdit> class="w-full max-w-lg">
        {(state) => (
          <Show when={state.payload} keyed>
            {(edit) => {
              const [alt, setAlt] = createSignal(edit.alt);
              const [caption, setCaption] = createSignal(edit.caption);
              return (
                <div class="flex flex-col gap-4">
                  <DialogTitle class="text-lg font-semibold">{edit.fileName}</DialogTitle>
                  <DialogDescription class="text-sm text-muted">
                    {t("embedDialogs.altTextAndACaptionFor")}
                  </DialogDescription>
                  <TextField label={t("common.altText")} value={alt()} onValueChange={setAlt} />
                  <TextField
                    label={t("embedDialogs.caption")}
                    value={caption()}
                    onValueChange={setCaption}
                  />
                  <div class="flex justify-end gap-2">
                    <DialogClose>{t("common.cancel")}</DialogClose>
                    <Button
                      variant="solid"
                      onClick={() => {
                        props.onSave(edit.pos, {
                          alt: alt().trim() || null,
                          caption: caption().trim() || null,
                        });
                        props.controller.close();
                      }}
                    >
                      {t("common.save")}
                    </Button>
                  </div>
                </div>
              );
            }}
          </Show>
        )}
      </DialogContent>
    </Dialog>
  );
}

/** A component embed being added (`pos` null) or edited, inline or as a block. */
export interface ComponentEmbedEdit {
  pos: number | null;
  inline: boolean;
  /** The item (API data); null to pick a component first. */
  item: { id: string | null; component: string; data: Record<string, unknown> } | null;
  /** Where the API reports its errors: `body.components[2]`. */
  path: string;
}

/** A component item as the API takes it. */
export interface ComponentEmbedItem {
  id: string;
  component: string;
  data: Record<string, unknown>;
}

/**
 * Edits an embedded component item with the same block editor as component fields. The item is
 * part of the rich text value: in a localized rich text field it's the locale's own, in a shared
 * one it's the same in every locale, so its inner `localized` flags don't apply here.
 */
export function ComponentEmbedDialog(props: {
  controller: DialogController<ComponentEmbedEdit>;
  /** The rich text field: its allowed components. */
  field: FieldDef;
  locale: string;
  /** The entry form's errors, for the item's fields. */
  errors: FormErrors;
  onSave: (edit: ComponentEmbedEdit, item: ComponentEmbedItem) => void;
}) {
  const workspace = useWorkspace();
  return (
    <Dialog controller={props.controller}>
      <DialogBackdrop />
      <DialogContent<ComponentEmbedEdit> class="max-h-[90dvh] w-full max-w-2xl overflow-y-auto">
        {(state) => (
          <Show when={state.payload} keyed>
            {(edit) => {
              const snapshot = workspace().snapshot;
              // The item edited; for a new one, a blank block when only one component is allowed.
              const start = () => {
                const item = edit.item;
                if (item) {
                  const component = componentByApiId(snapshot, item.component);
                  return component
                    ? newBlock(snapshot, component, item.data, item.id ?? undefined)
                    : null;
                }
                const allowed = props.field.config?.allowedComponentIds ?? [];
                const only =
                  allowed.length === 1
                    ? snapshot.models.find((model) => model.id === allowed[0])
                    : undefined;
                return only ? newBlock(snapshot, only, initialData(only)) : null;
              };
              const [value, setValue] = createSignal<BlockValue | null>(start());
              const [local, setLocal] = createSignal<FormErrors>({});
              // A synthetic single component field with the rich text field's allowed components.
              const field: FieldDef = {
                ...props.field,
                type: "component",
                list: false,
                required: true,
                displayName: t("common.component"),
                config: { allowedComponentIds: props.field.config?.allowedComponentIds ?? [] },
              };
              const save = () => {
                const [block] = blockValuesOf(value());
                const component = block && componentByApiId(snapshot, block.component);
                if (!block || !component) {
                  setLocal({ [edit.path]: t("embedDialogs.chooseAComponent") });
                  return;
                }
                const result = toData(component, snapshot, block.data, `${edit.path}.`);
                if ("errors" in result) {
                  setLocal(result.errors);
                  return;
                }
                props.onSave(edit, { id: block.id, component: block.component, data: result.data });
                props.controller.close();
              };
              return (
                <div class="flex flex-col gap-4">
                  <DialogTitle class="text-lg font-semibold">
                    {edit.pos === null
                      ? t("embedDialogs.insertAComponent")
                      : t("embedDialogs.editComponent")}
                  </DialogTitle>
                  <DialogDescription class="text-sm text-muted">
                    {edit.inline
                      ? t("embedDialogs.shownInsideTheTextWhereThe")
                      : t("embedDialogs.shownAsABlockInThe")}{" "}
                    {props.field.localized
                      ? t("embedDialogs.itsContentBelongsToThisLocale")
                      : t("embedDialogs.itsContentIsTheSameIn")}
                  </DialogDescription>
                  <BlockLocaleContext value={null}>
                    <PerLocaleBlocks value={true}>
                      <ComponentField
                        label={t("common.component")}
                        name={edit.path}
                        required
                        field={field}
                        errors={{ ...props.errors, ...local() }}
                        error={local()[edit.path]}
                        locale={props.locale}
                        value={value()}
                        onValueChange={(next) => setValue(blockValuesOf(next)[0] ?? null)}
                      />
                    </PerLocaleBlocks>
                  </BlockLocaleContext>
                  <div class="flex justify-end gap-2">
                    <DialogClose>{t("common.cancel")}</DialogClose>
                    <Button variant="solid" disabled={value() === null} onClick={save}>
                      {edit.pos === null ? t("embedDialogs.insert") : t("common.save")}
                    </Button>
                  </div>
                </div>
              );
            }}
          </Show>
        )}
      </DialogContent>
    </Dialog>
  );
}
