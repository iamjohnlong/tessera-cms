import type { JSX } from "@solidjs/web";
import { createPaginatedQuery } from "@tessera/convex-solid";
import type { AssetKind } from "@tessera/core";
import {
  Badge,
  Button,
  EmptyState,
  Icon,
  RelativeTime,
  Skeleton,
  Toolbar,
  tableClasses,
} from "@tessera/ui";
import { Input } from "@ui-sdk/solid/input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, For, Match, Show, Switch } from "solid-js";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { ASSET_KIND_INFO, AssetThumb, type AssetView, formatBytes } from "./AssetThumb";

const PAGE_SIZE = 40;
const SEARCH_DELAY_MS = 200;

type KindFilter = AssetKind | "all";
const KIND_FILTERS: { value: KindFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "image", label: "Images" },
  { value: "video", label: "Videos" },
  { value: "audio", label: "Audio" },
  { value: "document", label: "Documents" },
  { value: "other", label: "Other" },
];

type Layout = "grid" | "list";

/**
 * The environment's assets as a grid or list, newest first, with a type filter and a search over
 * file names, titles and alt text. Choosing an asset calls `onChoose`; `selected` marks chosen
 * ones (and turns them into toggles).
 */
export function AssetLibrary(props: {
  onChoose: (asset: AssetView) => void;
  selected?: readonly string[];
  /** Restricts the type filter, e.g. to images for an image-only field. */
  kinds?: readonly AssetKind[] | undefined;
  /** What the empty library offers, e.g. an upload button. */
  emptyAction?: JSX.Element;
}) {
  const workspace = useWorkspace();
  const [kind, setKind] = createSignal<KindFilter>(
    props.kinds?.length === 1 ? (props.kinds[0] ?? "all") : "all",
  );
  const [layout, setLayout] = createSignal<Layout>("grid");
  const [text, setText] = createSignal("");
  const [search, setSearch] = createSignal("");
  createEffect(text, (value) => {
    const timer = window.setTimeout(() => setSearch(value.trim()), SEARCH_DELAY_MS);
    return () => window.clearTimeout(timer);
  });
  const filters = () =>
    KIND_FILTERS.filter(
      (filter) => !props.kinds || filter.value === "all" || props.kinds.includes(filter.value),
    );

  const assets = createPaginatedQuery(
    api.assets.list,
    () => {
      const current = kind();
      return {
        environmentId: workspace().environment._id,
        ...(current !== "all" ? { kind: current } : {}),
        ...(search() ? { search: search() } : {}),
      };
    },
    { initialNumItems: PAGE_SIZE },
  );
  const visible = () =>
    assets.results().filter((asset) => !props.kinds || props.kinds.includes(asset.kind));
  const isSelected = (asset: AssetView) => props.selected?.includes(asset._id) ?? false;
  const pressed = (asset: AssetView) =>
    props.selected ? (isSelected(asset) ? "true" : "false") : undefined;
  const filtered = () => search() !== "" || kind() !== "all";

  return (
    <div class="flex flex-col gap-4">
      <Toolbar label="Asset filters">
        <span class="relative w-full sm:w-64">
          <Icon
            name="search"
            class="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label="Search assets"
            placeholder="Search assets…"
            value={text()}
            onValueChange={(value) => setText(value)}
            class="h-8 w-full pl-8 text-[0.8125rem]"
          />
        </span>
        <Show when={filters().length > 2}>
          <SegmentedControl<KindFilter>
            aria-label="File type"
            value={kind()}
            onValueChange={(value) => value && setKind(value)}
            class="text-[0.8125rem]"
          >
            <SegmentedControlIndicator />
            <For each={filters()}>
              {(filter) => (
                <SegmentedControlItem value={filter.value}>{filter.label}</SegmentedControlItem>
              )}
            </For>
          </SegmentedControl>
        </Show>
        <SegmentedControl<Layout>
          aria-label="Layout"
          value={layout()}
          onValueChange={(value) => value && setLayout(value)}
          class="ml-auto"
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="grid" aria-label="Grid" title="Grid">
            <Icon name="layoutGrid" />
          </SegmentedControlItem>
          <SegmentedControlItem value="list" aria-label="List" title="List">
            <Icon name="list" />
          </SegmentedControlItem>
        </SegmentedControl>
      </Toolbar>
      <Show
        when={assets.status() !== "LoadingFirstPage"}
        fallback={
          <div role="status" class="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
            <span class="sr-only">Loading assets…</span>
            <For each={[0, 1, 2, 3, 4, 5]}>
              {() => (
                <div class="flex flex-col overflow-hidden rounded-xl border border-line bg-surface">
                  <Skeleton class="aspect-[4/3] w-full rounded-none opacity-15" />
                  <div class="flex flex-col gap-1.5 p-3">
                    <Skeleton class="h-3 w-3/4 opacity-25" />
                    <Skeleton class="h-2.5 w-1/2 opacity-15" />
                  </div>
                </div>
              )}
            </For>
          </div>
        }
      >
        <Show
          when={visible().length > 0}
          fallback={
            <div class="rounded-xl border border-dashed border-zinc-300 bg-surface dark:border-zinc-700">
              <EmptyState
                icon={filtered() ? "search" : "image"}
                title={filtered() ? "No assets match" : "No assets yet"}
                description={
                  filtered()
                    ? "Try another search or file type."
                    : "Upload images, videos and documents, drop them here, or paste them from the clipboard."
                }
                action={filtered() ? undefined : props.emptyAction}
              />
            </div>
          }
        >
          <Switch>
            <Match when={layout() === "grid"}>
              <ul
                aria-label="Assets"
                class="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3"
              >
                <For each={visible()}>
                  {(asset) => (
                    <li>
                      <button
                        type="button"
                        aria-pressed={pressed(asset)}
                        aria-label={asset.fileName}
                        onClick={() => props.onChoose(asset)}
                        class={`group flex w-full flex-col overflow-hidden rounded-xl border bg-surface text-left shadow-xs transition-[border-color,box-shadow] outline-none hover:shadow-sm focus-visible:ring-2 focus-visible:ring-brand ${
                          isSelected(asset)
                            ? "border-brand ring-2 ring-brand/40"
                            : "border-line hover:border-zinc-300 dark:hover:border-zinc-700"
                        }`}
                      >
                        <span class="relative block">
                          <AssetThumb asset={asset} class="aspect-[4/3] w-full" />
                          <span class="absolute inset-0 flex items-end bg-linear-to-t from-black/55 via-black/10 to-transparent p-2.5 text-[11px] font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">
                            {asset.width && asset.height
                              ? `${asset.width} × ${asset.height}`
                              : ASSET_KIND_INFO[asset.kind].label}
                            <span class="ml-auto inline-flex items-center gap-1">
                              {props.selected ? (isSelected(asset) ? "Remove" : "Select") : "Open"}
                              <Icon name="arrowRight" class="size-3" />
                            </span>
                          </span>
                          <Show when={isSelected(asset)}>
                            <span class="absolute top-2 right-2 flex size-5 items-center justify-center rounded-full bg-brand text-white shadow-sm">
                              <Icon name="check" class="size-3" />
                            </span>
                          </Show>
                        </span>
                        <span class="flex min-w-0 flex-col gap-1 border-t border-line px-3 py-2.5">
                          <span class="truncate text-[0.8125rem] font-medium">
                            {asset.fileName}
                          </span>
                          <span class="flex items-center gap-1.5 text-xs text-muted">
                            <Badge>{ASSET_KIND_INFO[asset.kind].label}</Badge>
                            <span class="truncate">{formatBytes(asset.size)}</span>
                          </span>
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Match>
            <Match when={layout() === "list"}>
              <div class={tableClasses.frame}>
                <table class={tableClasses.table}>
                  <thead class={tableClasses.head}>
                    <tr>
                      <th class={tableClasses.headCell}>Name</th>
                      <th class={`${tableClasses.headCell} hidden sm:table-cell`}>Type</th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>Size</th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={visible()}>
                      {(asset) => (
                        <tr class={`${tableClasses.row} relative`}>
                          <td class={tableClasses.cell}>
                            <span class="flex min-w-0 items-center gap-3">
                              <AssetThumb
                                asset={asset}
                                class="size-9 shrink-0 rounded-md ring-1 ring-line"
                              />
                              <button
                                type="button"
                                aria-pressed={pressed(asset)}
                                onClick={() => props.onChoose(asset)}
                                class="min-w-0 truncate rounded-sm text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset"
                              >
                                {asset.fileName}
                              </button>
                              <Show when={isSelected(asset)}>
                                <Icon
                                  name="circleCheck"
                                  class="size-4 shrink-0 text-brand"
                                  label="Selected"
                                />
                              </Show>
                            </span>
                          </td>
                          <td class={`${tableClasses.cell} hidden sm:table-cell`}>
                            <Badge>{ASSET_KIND_INFO[asset.kind].label}</Badge>
                          </td>
                          <td
                            class={`${tableClasses.cell} hidden text-[0.8125rem] whitespace-nowrap text-muted tabular-nums md:table-cell`}
                          >
                            {asset.width && asset.height ? `${asset.width}×${asset.height} · ` : ""}
                            {formatBytes(asset.size)}
                          </td>
                          <td
                            class={`${tableClasses.cell} hidden text-[0.8125rem] whitespace-nowrap text-muted md:table-cell`}
                          >
                            <RelativeTime time={asset._creationTime} />
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Match>
          </Switch>
          <Show when={assets.status() === "CanLoadMore"}>
            <div class="flex justify-center">
              <Button size="sm" onClick={() => assets.loadMore(PAGE_SIZE)}>
                Load more
              </Button>
            </div>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
