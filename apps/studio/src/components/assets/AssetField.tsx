import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import { type AssetKind, type FieldDef, mimeAllowed } from "@tessera/core";
import { Button } from "@tessera/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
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
  value: unknown;
  onValueChange: (value: string | string[] | null) => void;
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
                const asset = () => assets.data[index()] ?? null;
                return (
                  <li class="flex items-center gap-3 px-3 py-2 text-sm">
                    <Show
                      when={asset()}
                      fallback={
                        <span class="min-w-0 flex-1 text-muted">
                          Missing asset <code class="text-xs">{id}</code>
                        </span>
                      }
                    >
                      {(current) => (
                        <>
                          <AssetThumb asset={current()} class="size-12 shrink-0 rounded-md" />
                          <span class="min-w-0 flex-1">
                            <span class="block truncate font-medium">{current().fileName}</span>
                            <span class="block text-xs text-muted">
                              {current().width && current().height
                                ? `${current().width}×${current().height} · `
                                : ""}
                              {formatBytes(current().size)}
                            </span>
                          </span>
                          <Button
                            variant="outline"
                            aria-label={`Details of ${current().fileName}`}
                            onClick={() => setDetail(current()._id)}
                          >
                            Details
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
                      aria-label={`Remove ${asset()?.fileName ?? "asset"}`}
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
      <Show when={props.field.list || ids().length === 0}>
        <div>
          <Button variant="outline" onClick={() => setPicking(true)}>
            {props.field.list ? "Add assets" : "Choose asset"}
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
      <AssetPicker
        open={picking()}
        onOpenChange={setPicking}
        title={`Choose ${props.label}`}
        allowedMimeTypes={props.field.config?.allowedMimeTypes}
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
 * out of the library and can't be chosen.
 */
export function AssetPicker(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  allowedMimeTypes?: string[] | undefined;
  multiple: boolean;
  onPick: (assetIds: string[]) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="max-h-[90dvh] w-full max-w-4xl overflow-y-auto">
        <PickerBody {...props} />
      </DialogContent>
    </Dialog>
  );
}

function PickerBody(props: Parameters<typeof AssetPicker>[0]) {
  const workspace = useWorkspace();
  const [checked, setChecked] = createSignal<string[]>([]);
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
        {patterns().length > 0
          ? `Accepts ${patterns().join(", ")}.`
          : "Choose from the library, or upload new files."}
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
        onChoose={(asset) => {
          if (!mimeAllowed(patterns(), asset.mimeType)) return;
          if (!props.multiple) return choose([asset._id]);
          setChecked(
            checked().includes(asset._id)
              ? checked().filter((id) => id !== asset._id)
              : [...checked(), asset._id],
          );
        }}
      />
      <div class="sticky bottom-0 flex justify-end gap-2 bg-white pt-2 dark:bg-slate-950">
        <DialogClose>Cancel</DialogClose>
        <Show when={props.multiple}>
          <Button
            variant="solid"
            disabled={checked().length === 0}
            onClick={() => choose(checked())}
          >
            {checked().length > 1 ? `Add ${checked().length} assets` : "Add asset"}
          </Button>
        </Show>
      </div>
    </div>
  );
}
