import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction, useConvexMutation } from "@tessera/convex-solid";
import { Button, SelectField, TextAreaField, TextField } from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { AssetThumb, type AssetView, formatBytes } from "./AssetThumb";

/** An asset's details in a sheet from the right: preview, focal point, texts, and deleting. */
export function AssetDetail(props: {
  assetId: Id<"assets"> | null;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Drawer
      side="right"
      open={props.assetId !== null}
      onOpenChange={(open) => props.onOpenChange(open)}
    >
      <DrawerBackdrop class="bg-black/30" />
      <DrawerContent class="w-[min(40rem,95vw)] max-w-none gap-0 p-0">
        <Show when={props.assetId}>
          {(assetId) => (
            <AssetDetailBody assetId={assetId()} onClose={() => props.onOpenChange(false)} />
          )}
        </Show>
      </DrawerContent>
    </Drawer>
  );
}

function AssetDetailBody(props: { assetId: Id<"assets">; onClose: () => void }) {
  const workspace = useWorkspace();
  const asset = useQuery(() => convexQuery(api.assets.get, { assetId: props.assetId }));
  const [locale, setLocale] = createSignal(workspace().environment.defaultLocale);

  return (
    <div class="flex h-full min-h-0 flex-col">
      <Loading fallback={<Spinner />}>
        <Show
          when={asset.data}
          fallback={
            <div class="flex flex-col gap-3 p-6">
              <DrawerTitle class="text-lg font-semibold">Asset not found</DrawerTitle>
              <DrawerClose>Close</DrawerClose>
            </div>
          }
        >
          {(current) => (
            // Keyed by asset and locale, so the text fields start from the stored values.
            <For each={[`${current()._id}:${locale()}`]}>
              {() => (
                <AssetForm
                  asset={current()}
                  locale={locale()}
                  onLocaleChange={setLocale}
                  onDeleted={props.onClose}
                />
              )}
            </For>
          )}
        </Show>
      </Loading>
    </div>
  );
}

function AssetForm(props: {
  asset: AssetView;
  locale: string;
  onLocaleChange: (locale: string) => void;
  onDeleted: () => void;
}) {
  const workspace = useWorkspace();
  const update = useConvexMutation(api.assets.update);
  const remove = useConvexMutation(api.assets.remove);
  const confirmDelete = createConfirm();
  const [fileName, setFileName] = createSignal(props.asset.fileName);
  const [alt, setAlt] = createSignal(props.asset.alt[props.locale] ?? "");
  // A suggestion only fills the field; saving is still the person's call.
  const suggestAlt = useConvexAction(api.assist.altText);
  const [suggesting, setSuggesting] = createSignal(false);
  const [title, setTitle] = createSignal(props.asset.title[props.locale] ?? "");
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const canEdit = () => workspace().permissions.includes("content:update");

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await update({
        assetId: props.asset._id,
        fileName: fileName(),
        locale: props.locale,
        alt: alt(),
        title: title(),
      });
      toast("Asset saved");
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setSaving(false);
    }
  };

  const setFocalPoint = (event: MouseEvent & { currentTarget: HTMLElement }) => {
    if (!canEdit()) return;
    const box = event.currentTarget.getBoundingClientRect();
    const clamp = (value: number) => Math.min(1, Math.max(0, Math.round(value * 1000) / 1000));
    void update({
      assetId: props.asset._id,
      focalPoint: {
        x: clamp((event.clientX - box.left) / box.width),
        y: clamp((event.clientY - box.top) / box.height),
      },
    }).catch((cause) =>
      toast("Couldn't set the focal point", { description: toAppError(cause).message }),
    );
  };

  const onDelete = async () => {
    if (!(await confirmDelete())) return;
    const { _id: assetId, fileName } = props.asset;
    // Close first: once the asset is gone, this sheet has nothing left to show.
    props.onDeleted();
    try {
      await remove({ assetId });
      toast("Asset deleted", { description: fileName });
    } catch (cause) {
      toast("Couldn't delete the asset", { description: toAppError(cause).message });
    }
  };

  const details = () => [
    ["Type", props.asset.mimeType],
    ["Size", formatBytes(props.asset.size)],
    ...(props.asset.width && props.asset.height
      ? [["Dimensions", `${props.asset.width} × ${props.asset.height}`]]
      : []),
    ["Uploaded", new Date(props.asset._creationTime).toLocaleString()],
  ];

  return (
    <>
      <div class="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
        <DrawerTitle class="min-w-0 truncate text-lg font-semibold">
          {props.asset.fileName}
        </DrawerTitle>
        <DrawerClose>Close</DrawerClose>
      </div>
      <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto p-6">
        <Show
          when={props.asset.kind === "image" && props.asset.url}
          fallback={<AssetThumb asset={props.asset} class="h-40 w-full rounded-lg" />}
        >
          {(url) => (
            <figure class="m-0 flex flex-col gap-2">
              {/* Clicking the picture sets the focal point that cropped versions center on. */}
              <button
                type="button"
                aria-label="Set the focal point where you click"
                disabled={!canEdit()}
                onClick={setFocalPoint}
                class="relative mx-auto block w-fit max-w-full cursor-crosshair overflow-hidden rounded-lg border border-line bg-slate-50 p-0 disabled:cursor-default"
                style={{ "background-color": props.asset.dominantColor }}
              >
                <img
                  src={url()}
                  alt={props.asset.alt[props.locale] ?? ""}
                  class="block max-h-80 max-w-full"
                />
                <Show when={props.asset.focalPoint}>
                  {(point) => (
                    <span
                      aria-hidden="true"
                      class="pointer-events-none absolute size-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-indigo-500/60 shadow"
                      style={{ left: `${point().x * 100}%`, top: `${point().y * 100}%` }}
                    />
                  )}
                </Show>
              </button>
              <figcaption class="flex items-center justify-between text-xs text-muted">
                <span>
                  {props.asset.focalPoint
                    ? `Focal point ${Math.round(props.asset.focalPoint.x * 100)}%, ${Math.round(props.asset.focalPoint.y * 100)}%: crops center here.`
                    : "Click the image to set a focal point for crops."}
                </span>
                <Show when={props.asset.focalPoint && canEdit()}>
                  <Button
                    variant="outline"
                    onClick={() => void update({ assetId: props.asset._id, focalPoint: null })}
                  >
                    Clear
                  </Button>
                </Show>
              </figcaption>
            </figure>
          )}
        </Show>
        <dl class="m-0 grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
          <For each={details()}>
            {([term, value]) => (
              <>
                <dt class="text-muted">{term}</dt>
                <dd class="m-0">{value}</dd>
              </>
            )}
          </For>
          <Show when={props.asset.dominantColor}>
            {(color) => (
              <>
                <dt class="text-muted">Color</dt>
                <dd class="m-0 flex items-center gap-2">
                  <span
                    class="size-3 rounded-full border border-line"
                    style={{ "background-color": color() }}
                  />
                  {color()}
                </dd>
              </>
            )}
          </Show>
        </dl>
        <form
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <TextField
            label="File name"
            value={fileName()}
            onValueChange={setFileName}
            disabled={!canEdit()}
          />
          <Show when={workspace().environment.locales.length > 1}>
            <div class="w-56">
              <SelectField
                label="Locale"
                description="Alt text and title are per locale."
                options={workspace().environment.locales.map((l) => ({
                  value: l.code,
                  label: l.displayName,
                }))}
                value={props.locale}
                onValueChange={(value) => value && props.onLocaleChange(value)}
              />
            </div>
          </Show>
          <TextAreaField
            label="Alt text"
            description="Describes the image for people who can't see it."
            rows={2}
            value={alt()}
            onValueChange={setAlt}
            disabled={!canEdit()}
          />
          <Show when={canEdit() && props.asset.mimeType.startsWith("image/")}>
            <div>
              <Button
                variant="outline"
                disabled={suggesting()}
                onClick={() => {
                  setSuggesting(true);
                  void suggestAlt({ assetId: props.asset._id, locale: props.locale })
                    .then((text) => setAlt(text))
                    .catch((cause) =>
                      toast("Couldn't suggest alt text", {
                        description: toAppError(cause).message,
                      }),
                    )
                    .finally(() => setSuggesting(false));
                }}
              >
                {suggesting() ? "Looking at the image…" : "✦ Suggest alt text"}
              </Button>
            </div>
          </Show>
          <TextField label="Title" value={title()} onValueChange={setTitle} disabled={!canEdit()} />
          <Show when={error()}>
            <p role="alert" class="m-0 text-xs text-red-600">
              {error()}
            </p>
          </Show>
          <div class="flex flex-wrap items-center gap-2">
            <Show when={canEdit()}>
              <Button type="submit" variant="solid" disabled={saving()}>
                Save
              </Button>
            </Show>
            <Show when={props.asset.url}>
              {(url) => (
                <>
                  <Button
                    variant="outline"
                    onClick={() => {
                      void navigator.clipboard.writeText(url());
                      toast("URL copied");
                    }}
                  >
                    Copy URL
                  </Button>
                  <a
                    href={url()}
                    target="_blank"
                    rel="noopener"
                    class="text-sm text-brand underline"
                  >
                    Open file
                  </a>
                </>
              )}
            </Show>
            <Show when={workspace().permissions.includes("content:delete")}>
              <span class="ml-auto">
                <Button variant="destructive" onClick={() => void onDelete()}>
                  Delete
                </Button>
              </span>
            </Show>
          </div>
        </form>
      </div>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <div class="flex flex-col gap-4">
            <AlertDialogTitle class="text-lg font-semibold">Delete this asset?</AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-muted">
              The file is removed. Entries that use it will show nothing in its place.
            </AlertDialogDescription>
            <div class="flex justify-end gap-2">
              <AlertDialogClose>Cancel</AlertDialogClose>
              <AlertDialogClose data-variant="destructive" value="confirm">
                Delete asset
              </AlertDialogClose>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
