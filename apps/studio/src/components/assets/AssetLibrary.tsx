import { createPaginatedQuery } from "@tessera/convex-solid";
import type { AssetKind } from "@tessera/core";
import { Button, TextField } from "@tessera/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, For, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { AssetThumb, type AssetView, formatBytes } from "./AssetThumb";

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

/**
 * The environment's assets as a grid, newest first, with a type filter and a search over file
 * names, titles and alt text. Choosing a card calls `onChoose`; `selected` marks chosen cards.
 */
export function AssetLibrary(props: {
  onChoose: (asset: AssetView) => void;
  selected?: readonly string[];
  /** Restricts the type filter, e.g. to images for an image-only field. */
  kinds?: readonly AssetKind[] | undefined;
}) {
  const workspace = useWorkspace();
  const [kind, setKind] = createSignal<KindFilter>(
    props.kinds?.length === 1 ? (props.kinds[0] ?? "all") : "all",
  );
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

  return (
    <div class="flex flex-col gap-4">
      <div class="flex flex-wrap items-end gap-3">
        <div class="w-64">
          <TextField label="Search" type="search" value={text()} onValueChange={setText} />
        </div>
        <Show when={filters().length > 2}>
          <SegmentedControl<KindFilter>
            aria-label="File type"
            value={kind()}
            onValueChange={(value) => value && setKind(value)}
          >
            <SegmentedControlIndicator />
            <For each={filters()}>
              {(filter) => (
                <SegmentedControlItem value={filter.value}>{filter.label}</SegmentedControlItem>
              )}
            </For>
          </SegmentedControl>
        </Show>
      </div>
      <Show when={assets.status() !== "LoadingFirstPage"} fallback={<Spinner />}>
        <ul aria-label="Assets" class="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
          <For
            each={visible()}
            fallback={
              <li class="col-span-full rounded-lg border border-line p-8 text-center text-sm text-muted">
                {search() ? "No assets match." : "No assets yet. Upload some above."}
              </li>
            }
          >
            {(asset) => {
              const isSelected = () => props.selected?.includes(asset._id) ?? false;
              return (
                <li>
                  <button
                    type="button"
                    aria-pressed={props.selected ? (isSelected() ? "true" : "false") : undefined}
                    aria-label={asset.fileName}
                    onClick={() => props.onChoose(asset)}
                    class={`flex w-full flex-col overflow-hidden rounded-lg border bg-white text-left hover:border-indigo-400 dark:bg-slate-900 ${
                      isSelected() ? "border-indigo-500 ring-2 ring-indigo-300" : "border-line"
                    }`}
                  >
                    <AssetThumb asset={asset} class="aspect-square w-full" />
                    <span class="flex flex-col px-2 py-1.5">
                      <span class="truncate text-xs font-medium">{asset.fileName}</span>
                      <span class="text-[11px] text-muted">
                        {asset.width && asset.height ? `${asset.width}×${asset.height} · ` : ""}
                        {formatBytes(asset.size)}
                      </span>
                    </span>
                  </button>
                </li>
              );
            }}
          </For>
        </ul>
        <Show when={assets.status() === "CanLoadMore"}>
          <div>
            <Button variant="outline" onClick={() => assets.loadMore(PAGE_SIZE)}>
              Load more
            </Button>
          </div>
        </Show>
      </Show>
    </div>
  );
}
