import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexAction, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Icon,
  RelativeTime,
  SelectField,
  Skeleton,
  TextAreaField,
  TextField,
} from "@tessera/ui";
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
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { SpinnerIcon } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { ASSET_KIND_INFO, AssetThumb, type AssetView, formatBytes } from "./AssetThumb";

const CLOSE_CLASS =
  "flex size-8 shrink-0 items-center justify-center rounded-md text-muted transition-colors hover:bg-canvas hover:text-ink";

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
      <Loading
        fallback={
          <div role="status" class="flex flex-col gap-5 p-6">
            <span class="sr-only">Loading the asset…</span>
            <Skeleton class="h-5 w-1/2 opacity-25" />
            <Skeleton class="h-64 w-full rounded-xl opacity-15" />
            <Skeleton class="h-24 w-full rounded-xl opacity-10" />
          </div>
        }
      >
        <Show
          when={asset.data}
          fallback={
            <div class="flex items-center justify-between gap-3 border-b border-line px-6 py-4">
              <DrawerTitle class="text-base font-semibold">Asset not found</DrawerTitle>
              <DrawerClose aria-label="Close" class={CLOSE_CLASS}>
                <Icon name="x" />
              </DrawerClose>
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
  const formId = () => `asset-form-${props.asset._id}`;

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

  const copyUrl = (url: string) => {
    void navigator.clipboard.writeText(url);
    toast("URL copied");
  };

  return (
    <>
      <header class="flex items-center gap-3 border-b border-line px-5 py-3.5">
        <AssetThumb asset={props.asset} class="size-9 shrink-0 rounded-lg ring-1 ring-line" />
        <div class="flex min-w-0 flex-1 flex-col">
          <DrawerTitle class="truncate text-[0.9375rem] font-semibold">
            {props.asset.fileName}
          </DrawerTitle>
          <span class="truncate text-xs text-muted">
            {ASSET_KIND_INFO[props.asset.kind].label} · {formatBytes(props.asset.size)}
          </span>
        </div>
        <Menu
          onAction={(value) => {
            if (value === "copy" && props.asset.url) copyUrl(props.asset.url);
            if (value === "delete") void onDelete();
          }}
        >
          <MenuTrigger
            data-icon-only=""
            data-size="sm"
            aria-label="More actions"
            title="More actions"
          >
            <Icon name="ellipsis" />
          </MenuTrigger>
          <MenuContent align="end" class="min-w-48">
            <Show when={props.asset.url}>
              {(url) => (
                <>
                  <MenuItem
                    render={(attributes) => (
                      <a {...attributes} href={url()} target="_blank" rel="noopener" />
                    )}
                  >
                    <Icon name="externalLink" />
                    Open file
                  </MenuItem>
                  <MenuItem value="copy">
                    <Icon name="copy" />
                    Copy URL
                  </MenuItem>
                </>
              )}
            </Show>
            <Show when={workspace().permissions.includes("content:delete")}>
              <Show when={props.asset.url}>
                <MenuSeparator />
              </Show>
              <MenuItem
                value="delete"
                data-agent-confirm="Deletes this file from the library"
                class="text-red-600 dark:text-red-400"
              >
                <Icon name="trash" />
                Delete asset
              </MenuItem>
            </Show>
          </MenuContent>
        </Menu>
        <DrawerClose aria-label="Close" class={CLOSE_CLASS}>
          <Icon name="x" />
        </DrawerClose>
      </header>
      <div class="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-5 py-5">
        <Show
          when={props.asset.kind === "image" && props.asset.url}
          fallback={<AssetThumb asset={props.asset} class="h-48 w-full shrink-0 rounded-xl" />}
        >
          {(url) => (
            <figure class="m-0 flex flex-col gap-2">
              <div class="flex justify-center rounded-xl border border-line bg-canvas bg-[conic-gradient(rgb(0_0_0/0.04)_25%,transparent_0_50%,rgb(0_0_0/0.04)_0_75%,transparent_0)] bg-[size:16px_16px] p-4 dark:bg-[conic-gradient(rgb(255_255_255/0.04)_25%,transparent_0_50%,rgb(255_255_255/0.04)_0_75%,transparent_0)]">
                {/* Clicking the picture sets the focal point that cropped versions center on. */}
                <button
                  type="button"
                  aria-label="Set the focal point where you click"
                  disabled={!canEdit()}
                  onClick={setFocalPoint}
                  class="relative block w-fit max-w-full cursor-crosshair overflow-hidden rounded-lg p-0 shadow-sm disabled:cursor-default"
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
                        class="pointer-events-none absolute size-6 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white bg-indigo-500/50 shadow-[0_0_0_1px_rgb(0_0_0/0.25),0_2px_6px_rgb(0_0_0/0.3)]"
                        style={{ left: `${point().x * 100}%`, top: `${point().y * 100}%` }}
                      />
                    )}
                  </Show>
                </button>
              </div>
              <figcaption class="flex min-h-7 items-center justify-between gap-3 text-xs text-muted">
                <span class="flex items-center gap-1.5">
                  <Icon name="mapPin" class="size-3.5" />
                  {props.asset.focalPoint
                    ? `Focal point ${Math.round(props.asset.focalPoint.x * 100)}%, ${Math.round(props.asset.focalPoint.y * 100)}%: crops center here.`
                    : canEdit()
                      ? "Click the image to set a focal point for crops."
                      : "No focal point: crops center on the middle."}
                </span>
                <Show when={props.asset.focalPoint && canEdit()}>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => void update({ assetId: props.asset._id, focalPoint: null })}
                  >
                    Clear
                  </Button>
                </Show>
              </figcaption>
            </figure>
          )}
        </Show>
        <div class="shrink-0 overflow-hidden rounded-xl border border-line bg-surface">
          <dl class="m-0 -mr-px -mb-px grid grid-cols-2 sm:grid-cols-3">
            <For
              each={[
                ["Type", props.asset.mimeType],
                ["Size", formatBytes(props.asset.size)],
                ...(props.asset.width && props.asset.height
                  ? [["Dimensions", `${props.asset.width} × ${props.asset.height}`]]
                  : []),
              ]}
            >
              {([term, value]) => (
                <div class="flex min-w-0 flex-col gap-0.5 border-r border-b border-line px-3.5 py-2.5">
                  <dt class="text-xs text-muted">{term}</dt>
                  <dd class="m-0 truncate text-[0.8125rem] font-medium" title={value}>
                    {value}
                  </dd>
                </div>
              )}
            </For>
            <Show when={props.asset.dominantColor}>
              {(color) => (
                <div class="flex min-w-0 flex-col gap-0.5 border-r border-b border-line px-3.5 py-2.5">
                  <dt class="text-xs text-muted">Color</dt>
                  <dd class="m-0 flex items-center gap-2 text-[0.8125rem] font-medium">
                    <span
                      class="size-3 rounded-full ring-1 ring-black/10 dark:ring-white/15"
                      style={{ "background-color": color() }}
                    />
                    <span class="font-mono text-xs">{color()}</span>
                  </dd>
                </div>
              )}
            </Show>
            <div class="flex min-w-0 flex-col gap-0.5 border-r border-b border-line px-3.5 py-2.5">
              <dt class="text-xs text-muted">Uploaded</dt>
              <dd class="m-0 text-[0.8125rem] font-medium">
                <RelativeTime time={props.asset._creationTime} />
              </dd>
            </div>
          </dl>
        </div>
        <form
          id={formId()}
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            void save();
          }}
        >
          <div class="flex items-center justify-between gap-3">
            <h3 class="text-[0.8125rem] font-semibold">Details</h3>
            <Show when={!canEdit()}>
              <Badge>Read only</Badge>
            </Show>
          </div>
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
          <div class="flex flex-col gap-1.5">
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
                  variant="ghost"
                  size="sm"
                  class="-ml-2.5"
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
                  <Show when={suggesting()} fallback={<Icon name="sparkles" class="text-brand" />}>
                    <SpinnerIcon class="size-3.5" />
                  </Show>
                  {suggesting() ? "Looking at the image…" : "Suggest alt text"}
                </Button>
              </div>
            </Show>
          </div>
          <TextField label="Title" value={title()} onValueChange={setTitle} disabled={!canEdit()} />
        </form>
      </div>
      <footer class="flex flex-wrap items-center gap-2 border-t border-line bg-surface px-5 py-3">
        <Show when={props.asset.url}>
          {(url) => (
            <Button size="sm" onClick={() => copyUrl(url())}>
              <Icon name="copy" />
              Copy URL
            </Button>
          )}
        </Show>
        <Show when={error()}>
          <p
            role="alert"
            class="m-0 min-w-0 flex-1 truncate text-xs text-red-600 dark:text-red-400"
          >
            {error()}
          </p>
        </Show>
        <Show when={canEdit()}>
          <Button type="submit" form={formId()} variant="solid" disabled={saving()} class="ml-auto">
            Save
          </Button>
        </Show>
      </footer>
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
