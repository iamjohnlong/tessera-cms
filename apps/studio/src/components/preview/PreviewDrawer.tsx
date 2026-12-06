import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { type ModelDef, resolvePreviewUrl } from "@tessera/core";
import { Button } from "@tessera/ui";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerHandle,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/solid/drawer";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createPreviewToken } from "~/lib/preview";
import { useWorkspace } from "~/lib/workspace";

type Device = "desktop" | "tablet" | "mobile";
const DEVICE_WIDTHS: Record<Device, string> = { desktop: "100%", tablet: "768px", mobile: "390px" };

const SHARE_DURATIONS = [
  { value: "1", label: "For 1 hour" },
  { value: "24", label: "For 1 day" },
  { value: "168", label: "For 7 days" },
];

/**
 * Where the preview rests: half the screen, with the editor above it still usable (edit, save,
 * watch the preview change), or nearly the whole screen.
 */
const SNAP_POINTS = [0.5, 1];

interface PreviewProps {
  model: ModelDef;
  entry: { id: string; data: Record<string, unknown> };
  locale: string;
  title: string;
}

/**
 * The entry as the frontend shows it, in a sheet that slides up from the bottom: the model's
 * preview URL with a preview token, framed as a desktop, tablet or phone. The frontend reads
 * drafts through a live subscription, so a saved draft appears without reloading the frame.
 * The trigger is the editor's Preview button; `open` is the page's `preview` search parameter.
 */
export function PreviewDrawer(
  props: PreviewProps & { open: boolean; onOpenChange: (open: boolean) => void },
) {
  return (
    <Drawer
      side="bottom"
      open={props.open}
      onOpenChange={(open) => props.onOpenChange(open)}
      snapPoints={SNAP_POINTS}
      modalAbove={SNAP_POINTS[0]}
    >
      <DrawerTrigger>Preview</DrawerTrigger>
      <DrawerBackdrop class="bg-black/30" />
      {/* --drawer-progress is registered with `inherits: false`, so the sheet copies it into a
          variable its children can read. */}
      <DrawerContent class="h-[calc(100dvh-4rem)] max-h-none max-w-none gap-0 overflow-hidden p-0 [--sheet-shown:var(--drawer-progress)]">
        {/* Sized to the part of the sheet on screen, so the frame never runs below the fold. */}
        <div class="flex h-[calc(var(--sheet-shown,1)*100%)] min-h-0 flex-col">
          <DrawerHandle
            aria-label="Resize preview"
            class="mx-auto mt-2 h-1.5 w-12 shrink-0 cursor-grab rounded-full border-0 bg-slate-300 p-0 hover:bg-slate-400 dark:bg-slate-600"
          />
          <PreviewPanel {...props} />
        </div>
      </DrawerContent>
    </Drawer>
  );
}

/** The sheet's body; created when the sheet opens, which is when a preview token is fetched. */
function PreviewPanel(props: PreviewProps) {
  const workspace = useWorkspace();
  const urls = useQuery(() =>
    convexQuery(api.previews.listUrls, { environmentId: workspace().environment._id }),
  );
  const shareLink = useConvexMutation(api.previews.shareLink);
  const token = createPreviewToken(() => workspace().environment._id);
  const [selectedId, setSelectedId] = createSignal<string | null>(null);
  const [device, setDevice] = createSignal<Device>("desktop");
  const [frameKey, setFrameKey] = createSignal(0);

  const modelUrls = () => urls.data.filter((url) => url.modelId === props.model.id);
  const selected = () => modelUrls().find((url) => url._id === selectedId()) ?? modelUrls()[0];
  const urlFor = (template: string, previewToken: string) =>
    resolvePreviewUrl(template, {
      ...props.entry.data,
      id: props.entry.id,
      locale: props.locale,
      stage: "DRAFT",
      token: previewToken,
      model: props.model.apiId,
      environment: workspace().environment.apiId,
    });

  const share = async (hours: number) => {
    const template = selected()?.template;
    if (!template) return;
    try {
      const link = await shareLink({
        environmentId: workspace().environment._id,
        name: `${props.title} (${props.model.displayName})`,
        expiresInHours: hours,
      });
      await navigator.clipboard.writeText(urlFor(template, link.token));
      toast("Preview link copied", {
        description: `Anyone with the link can see drafts until ${new Date(link.expiresAt).toLocaleString()}.`,
      });
    } catch (error) {
      toast("Couldn't create the link", { description: toAppError(error).message });
    }
  };

  return (
    <>
      <div class="flex flex-wrap items-center gap-2 border-b border-line px-4 pt-1 pb-3">
        <DrawerTitle class="mr-2 min-w-0 truncate text-base">Preview · {props.title}</DrawerTitle>
        <Loading>
          <Show when={modelUrls().length > 1}>
            <Select<string>
              value={selected()?._id ?? null}
              onValueChange={(value) => setSelectedId(value)}
              itemToLabel={(id) => modelUrls().find((u) => u._id === id)?.name ?? id}
            >
              <SelectTrigger aria-label="Preview URL" class="h-8 min-w-36">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <For each={modelUrls()}>
                  {(option) => <SelectItem value={option._id}>{option.name}</SelectItem>}
                </For>
              </SelectContent>
            </Select>
          </Show>
        </Loading>
        <SegmentedControl<Device>
          aria-label="Device"
          value={device()}
          onValueChange={(value) => value && setDevice(value)}
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="desktop">Desktop</SegmentedControlItem>
          <SegmentedControlItem value="tablet">Tablet</SegmentedControlItem>
          <SegmentedControlItem value="mobile">Mobile</SegmentedControlItem>
        </SegmentedControl>
        <div class="ml-auto flex items-center gap-2">
          <Show when={selected() && token()}>
            <Button variant="outline" onClick={() => setFrameKey(frameKey() + 1)}>
              Reload
            </Button>
            <a
              href={urlFor(selected()?.template ?? "", token() ?? "")}
              target="_blank"
              rel="noopener"
              class="text-sm text-brand underline"
            >
              Open in new tab
            </a>
            <Show when={workspace().permissions.includes("content:update")}>
              <Menu onAction={(value) => share(Number(value))}>
                <MenuTrigger>Share</MenuTrigger>
                <MenuContent align="end">
                  <MenuGroup>
                    <MenuGroupLabel>Copy a preview link</MenuGroupLabel>
                    <For each={SHARE_DURATIONS}>
                      {(duration) => <MenuItem value={duration.value}>{duration.label}</MenuItem>}
                    </For>
                  </MenuGroup>
                </MenuContent>
              </Menu>
            </Show>
          </Show>
          <DrawerClose>Close</DrawerClose>
        </div>
      </div>
      {/* The frame keeps its own pointer drags; the handle and header move the sheet. */}
      <div
        data-drawer-no-drag
        class="flex min-h-0 flex-1 justify-center overflow-auto bg-slate-50 p-3 dark:bg-slate-900"
      >
        <Loading fallback={<Spinner />}>
          <Show
            when={selected()}
            fallback={
              <div class="flex flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted">
                <p>{props.model.displayName} has no preview URL yet.</p>
                <Show when={workspace().permissions.includes("settings:write")}>
                  <Link
                    to="/projects/$slug/settings"
                    params={{ slug: workspace().project.slug }}
                    search={{ env: workspace().environment.apiId }}
                    hash="previews"
                    class="text-brand underline"
                  >
                    Add one in Settings
                  </Link>
                </Show>
              </div>
            }
          >
            {(url) => (
              <Show when={token()} fallback={<Spinner label="Starting preview…" />}>
                {(previewToken) => (
                  // Keyed by the reload counter: a new frame loads the page again.
                  <For each={[frameKey()]}>
                    {() => (
                      <iframe
                        title={`Preview of ${props.title}`}
                        src={urlFor(url().template, previewToken())}
                        style={{ width: DEVICE_WIDTHS[device()] }}
                        class="h-full max-w-full rounded-lg border border-line bg-white shadow-sm transition-[width] duration-200"
                      />
                    )}
                  </For>
                )}
              </Show>
            )}
          </Show>
        </Loading>
      </div>
    </>
  );
}
