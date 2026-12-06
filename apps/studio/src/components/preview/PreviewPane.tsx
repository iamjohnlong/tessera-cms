import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { type ModelDef, resolvePreviewUrl } from "@tessera/core";
import { Button } from "@tessera/ui";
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
 * The entry as the frontend shows it, next to the editor: the model's preview URL with a
 * preview token, in a frame sized like a phone, a tablet or a desktop. The frontend reads drafts
 * through a live subscription, so a saved draft appears without reloading the frame.
 */
export function PreviewPane(props: {
  model: ModelDef;
  entry: { id: string; data: Record<string, unknown> };
  locale: string;
  title: string;
}) {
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
      const url = urlFor(template, link.token);
      await navigator.clipboard.writeText(url);
      toast("Preview link copied", {
        description: `Anyone with the link can see drafts until ${new Date(link.expiresAt).toLocaleString()}.`,
      });
    } catch (error) {
      toast("Couldn't create the link", { description: toAppError(error).message });
    }
  };

  return (
    <section
      aria-label="Preview"
      class="flex h-full min-h-0 flex-col overflow-hidden rounded-xl border border-line bg-slate-50 dark:bg-slate-900"
    >
      <Loading fallback={<Spinner />}>
        <Show
          when={selected()}
          fallback={
            <div class="flex flex-1 flex-col items-center justify-center gap-2 p-8 text-center text-sm text-muted">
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
            <>
              <div class="flex flex-wrap items-center gap-2 border-b border-line bg-white px-3 py-2 dark:bg-slate-950">
                <Show
                  when={modelUrls().length > 1}
                  fallback={<span class="text-sm font-medium">{url().name}</span>}
                >
                  <Select<string>
                    value={url()._id}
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
                  <Button variant="outline" onClick={() => setFrameKey(frameKey() + 1)}>
                    Reload
                  </Button>
                  <Show when={token()}>
                    {(previewToken) => (
                      <a
                        href={urlFor(url().template, previewToken())}
                        target="_blank"
                        rel="noopener"
                        class="text-sm text-brand underline"
                      >
                        Open
                      </a>
                    )}
                  </Show>
                  <Show when={workspace().permissions.includes("content:update")}>
                    <Menu onAction={(value) => share(Number(value))}>
                      <MenuTrigger>Share</MenuTrigger>
                      <MenuContent align="end">
                        <MenuGroup>
                          <MenuGroupLabel>Copy a preview link</MenuGroupLabel>
                          <For each={SHARE_DURATIONS}>
                            {(duration) => (
                              <MenuItem value={duration.value}>{duration.label}</MenuItem>
                            )}
                          </For>
                        </MenuGroup>
                      </MenuContent>
                    </Menu>
                  </Show>
                </div>
              </div>
              <div class="flex min-h-0 flex-1 justify-center overflow-auto p-3">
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
              </div>
            </>
          )}
        </Show>
      </Loading>
    </section>
  );
}
