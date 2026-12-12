import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import {
  type AssetKind,
  type AssetRules,
  assetRuleProblem,
  describeAssetRules,
  type FieldDef,
  mimeAllowed,
} from "@tessera-cms/core";
import { Button, Icon, IconButton, Skeleton } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { createSignal, For, Loading, Show } from "solid-js";
import { FieldFooter, FieldHeading, FieldName } from "~/components/entries/FieldInput";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { AssetDetail } from "./AssetDetail";
import { AssetLibrary } from "./AssetLibrary";
import { AssetThumb, formatBytes } from "./AssetThumb";
import { AssetUpload } from "./AssetUpload";

const KIND_OF_PATTERN: Record<string, AssetKind> = {
  "image/*": "image",
  "video/*": "video",
  "audio/*": "audio",
  "application/pdf": "document",
};

/** The asset ids held by an asset field's value: one id, a list of ids, or nothing. */
const idsOf = (value: unknown): string[] =>
  Array.isArray(value)
    ? value.filter((item): item is string => typeof item === "string")
    : typeof value === "string"
      ? [value]
      : [];

/**
 * Edits an asset field: the chosen files with thumbnails, a picker that browses the library or
 * uploads new files, and the asset's details in a sheet. Lists can be reordered.
 */
export function AssetField(props: {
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
}) {
  const workspace = useWorkspace();
  const [picking, setPicking] = createSignal(false);
  const [detail, setDetail] = createSignal<Id<"assets"> | null>(null);
  const ids = () => idsOf(props.value);
  const assets = useQuery(() =>
    convexQuery(api.assets.getMany, {
      environmentId: workspace().environment._id,
      assetIds: ids(),
    }),
  );
  const setIds = (next: string[]) =>
    props.onValueChange(props.field.list ? next : (next[0] ?? null));
  const move = (index: number, by: number) => {
    const next = [...ids()];
    const [item] = next.splice(index, 1);
    if (item === undefined) return;
    next.splice(index + by, 0, item);
    setIds(next);
  };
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
      <Loading fallback={<Skeleton class="h-16 w-full rounded-lg" />}>
        <Show when={ids().length > 0}>
          <ul
            class={`m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border bg-surface p-0 shadow-xs ${
              props.error ? "border-red-400 dark:border-red-500/60" : "border-line"
            }`}
            aria-label={props.label}
          >
            <For each={ids()}>
              {(id, index) => {
                const asset = () => assets.data[index()] ?? null;
                return (
                  <li class="group/row flex items-center gap-3 px-2.5 py-2 text-sm">
                    <Show
                      when={asset()}
                      fallback={
                        <span class="min-w-0 flex-1 px-1 text-muted">
                          <Trans
                            message="assetField.missingAsset"
                            values={{ id }}
                            tags={{ code: (children) => <code class="text-xs">{children}</code> }}
                          />
                        </span>
                      }
                    >
                      {(current) => (
                        <>
                          <AssetThumb
                            asset={current()}
                            class="size-12 shrink-0 rounded-md ring-1 ring-line"
                          />
                          <span class="min-w-0 flex-1">
                            <span class="block truncate font-medium" title={current().fileName}>
                              {current().fileName}
                            </span>
                            <span class="block text-xs text-muted">
                              {current().width && current().height
                                ? `${current().width}×${current().height} · `
                                : ""}
                              {formatBytes(current().size)}
                            </span>
                          </span>
                          <Button
                            variant="ghost"
                            size="sm"
                            aria-label={t("assetField.detailsOf", { fileName: current().fileName })}
                            onClick={() => setDetail(current()._id)}
                          >
                            {t("common.details")}
                          </Button>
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
                      label={t("assetField.remove", {
                        fileName: asset()?.fileName ?? t("assetField.asset"),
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
      <Show when={props.field.list || ids().length === 0}>
        <button
          type="button"
          class={`flex items-center justify-center gap-2 rounded-lg border border-dashed px-3 text-[0.8125rem] text-muted transition-colors hover:border-brand hover:bg-brand-soft hover:text-ink ${
            ids().length === 0 ? "py-5" : "py-2"
          } ${props.error && ids().length === 0 ? "border-red-400 dark:border-red-500/60" : "border-zinc-300 dark:border-zinc-700"}`}
          onClick={() => setPicking(true)}
        >
          <Icon name={ids().length === 0 ? "upload" : "plus"} class="size-4" />
          {props.field.list ? t("assetField.addAssets") : t("assetField.chooseAsset")}
        </button>
      </Show>
      <FieldFooter
        id={props.name}
        description={
          [props.description, describeAssetRules(props.field.config?.assetRules)]
            .filter(Boolean)
            .join(" · ") || undefined
        }
        error={props.error}
      />
      <AssetPicker
        open={picking()}
        onOpenChange={setPicking}
        title={t("assetField.choose", { label: props.label })}
        allowedMimeTypes={props.field.config?.allowedMimeTypes}
        assetRules={props.field.config?.assetRules}
        multiple={props.field.list}
        onPick={(picked) =>
          setIds(
            props.field.list ? [...ids(), ...picked.filter((id) => !ids().includes(id))] : picked,
          )
        }
      />
      <AssetDetail assetId={detail()} onOpenChange={(open) => !open && setDetail(null)} />
    </fieldset>
  );
}

/**
 * Chooses assets from the library or uploads new ones. Files the field doesn't accept are left
 * out of the library and can't be chosen; ones that break its asset rules (FS-03) show disabled,
 * with the reason.
 */
export function AssetPicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  allowedMimeTypes?: string[] | undefined;
  assetRules?: AssetRules | undefined;
  multiple: boolean;
  onPick: (assetIds: string[]) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-4xl">
        <PickerBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

function PickerBody(props: Parameters<typeof AssetPicker>[0]) {
  const workspace = useWorkspace();
  const [checked, setChecked] = createSignal<string[]>([]);
  const [detail, setDetail] = createSignal<Id<"assets"> | null>(null);
  const patterns = () => props.allowedMimeTypes ?? [];
  const kinds = () => {
    const mapped = patterns().map((pattern) => KIND_OF_PATTERN[pattern]);
    return mapped.length > 0 && mapped.every((kind) => kind !== undefined)
      ? mapped.filter((kind) => kind !== undefined)
      : undefined;
  };
  const choose = (assetIds: string[]) => {
    props.onPick(assetIds);
    props.onOpenChange(false);
  };

  return (
    <div class="flex flex-col gap-4">
      <DialogTitle class="text-lg font-semibold">{props.title}</DialogTitle>
      <DialogDescription class="text-sm text-muted">
        {[
          patterns().length > 0
            ? t("assetField.accepts", { patterns: patterns().join(", ") })
            : t("assetField.chooseFromTheLibraryOrUpload"),
          describeAssetRules(props.assetRules),
        ]
          .filter(Boolean)
          .join(" ")}
      </DialogDescription>
      <Show when={workspace().permissions.includes("content:create")}>
        <AssetUpload
          accept={patterns().join(",") || undefined}
          onUploaded={(uploaded) => {
            if (props.multiple)
              setChecked([...checked(), ...uploaded.filter((id) => !checked().includes(id))]);
            else if (uploaded[0]) choose([uploaded[0]]);
          }}
        />
      </Show>
      <AssetLibrary
        kinds={kinds()}
        selected={props.multiple ? checked() : undefined}
        unavailable={(asset) => {
          const problem = assetRuleProblem(props.assetRules, asset);
          return problem ? t("assetField.thisFile", { problem }) : undefined;
        }}
        onChoose={(asset) => {
          if (!mimeAllowed(patterns(), asset.mimeType)) return;
          if (assetRuleProblem(props.assetRules, asset)) return;
          if (!props.multiple) return choose([asset._id]);
          setChecked(
            checked().includes(asset._id)
              ? checked().filter((id) => id !== asset._id)
              : [...checked(), asset._id],
          );
        }}
        onDetails={(asset) => setDetail(asset._id)}
      />
      <AssetDetail assetId={detail()} onOpenChange={(open) => !open && setDetail(null)} />
      <div class="sticky bottom-0 flex justify-end gap-2 bg-surface pt-2">
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Show when={props.multiple}>
          <Button
            variant="solid"
            disabled={checked().length === 0}
            onClick={() => choose(checked())}
          >
            {t("assetField.addAssets2", { count: checked().length })}
          </Button>
        </Show>
      </div>
    </div>
  );
}
