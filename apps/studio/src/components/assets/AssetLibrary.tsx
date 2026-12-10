import type { JSX } from "@solidjs/web";
import { createPaginatedQuery } from "@tessera/convex-solid";
import type { AssetKind } from "@tessera/core";
import {
  Badge,
  Button,
  CheckboxControl,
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
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { ASSET_KIND_INFO, AssetThumb, type AssetView, formatBytes } from "./AssetThumb";
import {
  ASSET_DRAG_TYPE,
  clearFilters,
  createLibraryFilters,
  isFiltered,
  type KindFilter,
  type LibraryFilters,
  listArgs,
} from "./filters";

const PAGE_SIZE = 40;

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
 * file names, titles, alt text and tags. Choosing an asset calls `onChoose`; `selected` marks
 * chosen ones (and turns them into toggles). The library page adds folders, tags and saved
 * searches through `filters` and `toolbar`, and bulk selection through `checked`.
 */
export function AssetLibrary(props: {
  onChoose: (asset: AssetView) => void;
  selected?: readonly string[];
  /** Restricts the type filter, e.g. to images for an image-only field. */
  kinds?: readonly AssetKind[] | undefined;
  /** What the empty library offers, e.g. an upload button. */
  emptyAction?: JSX.Element;
  /** Shared filter state; without it the library keeps its own. */
  filters?: LibraryFilters;
  /** More toolbar controls, after the type filter. */
  toolbar?: JSX.Element;
  /** Assets ticked for bulk actions; with `onCheck`, each asset gets a checkbox and drags. */
  checked?: readonly string[];
  onCheck?: (assets: AssetView[], checked: boolean) => void;
  /**
   * Why an asset can't be chosen here (a field's asset rules, FS-03); such assets show disabled,
   * with the reason.
   */
  unavailable?: (asset: AssetView) => string | undefined;
}) {
  const workspace = useWorkspace();
  const filters =
    props.filters ??
    createLibraryFilters({ kind: props.kinds?.length === 1 ? props.kinds[0] : "all" });
  const [layout, setLayout] = createSignal<Layout>("grid");
  const kindFilters = () =>
    KIND_FILTERS.filter(
      (filter) => !props.kinds || filter.value === "all" || props.kinds.includes(filter.value),
    );

  const assets = createPaginatedQuery(
    api.assets.list,
    () => ({ environmentId: workspace().environment._id, ...listArgs(filters) }),
    { initialNumItems: PAGE_SIZE },
  );
  const visible = () =>
    assets.results().filter((asset) => !props.kinds || props.kinds.includes(asset.kind));
  const isSelected = (asset: AssetView) => props.selected?.includes(asset._id) ?? false;
  const isChecked = (asset: AssetView) => props.checked?.includes(asset._id) ?? false;
  const pressed = (asset: AssetView) =>
    props.selected ? (isSelected(asset) ? "true" : "false") : undefined;
  const allChecked = () =>
    visible().length > 0 && visible().every((asset) => isChecked(asset))
      ? true
      : visible().some((asset) => isChecked(asset))
        ? "indeterminate"
        : false;
  /** Dragging a ticked asset drags every ticked one; others drag alone. */
  const startDrag = (event: DragEvent, asset: AssetView) => {
    if (!props.onCheck || !event.dataTransfer) return;
    const ids = isChecked(asset) ? [...(props.checked ?? [])] : [asset._id];
    event.dataTransfer.setData(ASSET_DRAG_TYPE, JSON.stringify(ids));
    event.dataTransfer.setData(
      "text/plain",
      ids.length === 1 ? asset.fileName : `${ids.length} assets`,
    );
    event.dataTransfer.effectAllowed = "move";
  };

  return (
    <div class="flex min-w-0 flex-col gap-4">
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
            value={filters.text()}
            onValueChange={(value) => filters.setText(value)}
            class="h-8 w-full pl-8 text-[0.8125rem]"
          />
        </span>
        <Show when={kindFilters().length > 2}>
          {/* Phones get a select: the type buttons don't fit beside each other there. */}
          <SegmentedControl<KindFilter>
            aria-label="File type"
            value={filters.kind()}
            onValueChange={(value) => value && filters.setKind(value)}
            class="text-[0.8125rem] max-sm:hidden"
          >
            <SegmentedControlIndicator />
            <For each={kindFilters()}>
              {(filter) => (
                <SegmentedControlItem value={filter.value}>{filter.label}</SegmentedControlItem>
              )}
            </For>
          </SegmentedControl>
          <Select<KindFilter>
            value={filters.kind()}
            onValueChange={(value) => {
              if (value && !Array.isArray(value)) filters.setKind(value);
            }}
            itemToLabel={(value) =>
              kindFilters().find((filter) => filter.value === value)?.label ?? String(value)
            }
          >
            <SelectTrigger
              aria-label="File type"
              class="h-8 w-32 gap-1.5 text-[0.8125rem] sm:hidden"
            >
              <SelectValue />
              <Icon name="chevronDown" class="size-3.5 shrink-0 text-muted" />
            </SelectTrigger>
            <SelectContent>
              <For each={kindFilters()}>
                {(filter) => <SelectItem value={filter.value}>{filter.label}</SelectItem>}
              </For>
            </SelectContent>
          </Select>
        </Show>
        {props.toolbar}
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
                icon={isFiltered(filters) ? "search" : "image"}
                title={isFiltered(filters) ? "No assets match" : "No assets yet"}
                description={
                  isFiltered(filters)
                    ? "Try another search, folder or filter."
                    : "Upload images, videos and documents, drop them here, or paste them from the clipboard."
                }
                action={
                  isFiltered(filters) ? (
                    <Button size="sm" onClick={() => clearFilters(filters)}>
                      Clear filters
                    </Button>
                  ) : (
                    props.emptyAction
                  )
                }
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
                    <li
                      class="group/card relative [&_img]:[-webkit-user-drag:none]"
                      draggable={props.onCheck ? "true" : undefined}
                      onDragStart={(event) => startDrag(event, asset)}
                    >
                      <button
                        type="button"
                        aria-pressed={pressed(asset)}
                        aria-label={asset.fileName}
                        disabled={props.unavailable?.(asset) !== undefined}
                        title={props.unavailable?.(asset)}
                        onClick={() => props.onChoose(asset)}
                        class={`group flex w-full flex-col overflow-hidden rounded-xl border bg-surface text-left shadow-xs transition-[border-color,box-shadow] outline-none hover:shadow-sm focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:shadow-xs ${
                          isSelected(asset) || isChecked(asset)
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
                          <Show when={asset.visibility !== "public"}>
                            <span class="absolute right-2 bottom-2 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white group-hover:opacity-0">
                              <Icon name="key" class="size-3" />
                              {asset.visibility === "private" ? "Private" : "Until published"}
                            </span>
                          </Show>
                        </span>
                        <span class="flex min-w-0 flex-col gap-1 border-t border-line px-3 py-2.5">
                          <span
                            class="truncate text-[0.8125rem] font-medium"
                            title={asset.fileName}
                          >
                            {asset.fileName}
                          </span>
                          <span class="flex min-w-0 items-center gap-1.5 text-xs text-muted">
                            <Badge>{ASSET_KIND_INFO[asset.kind].label}</Badge>
                            <span class="shrink-0">{formatBytes(asset.size)}</span>
                            <Show when={asset.tags.length > 0}>
                              <span class="truncate" title={asset.tags.join(", ")}>
                                · {asset.tags.join(", ")}
                              </span>
                            </Show>
                          </span>
                          <Show when={props.unavailable?.(asset)}>
                            {(reason) => (
                              <span class="line-clamp-2 text-xs text-amber-700 dark:text-amber-300">
                                {reason()}
                              </span>
                            )}
                          </Show>
                        </span>
                      </button>
                      <Show when={props.onCheck}>
                        {(onCheck) => (
                          <span
                            class={`absolute top-2 left-2 flex rounded-md bg-surface/90 p-1 shadow-sm transition-opacity focus-within:opacity-100 group-hover/card:opacity-100 ${
                              (props.checked?.length ?? 0) > 0 ? "opacity-100" : "opacity-0"
                            }`}
                          >
                            <CheckboxControl
                              label={`Select ${asset.fileName}`}
                              checked={isChecked(asset)}
                              onCheckedChange={(checked) => onCheck()([asset], checked)}
                            />
                          </span>
                        )}
                      </Show>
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
                      <Show when={props.onCheck}>
                        {(onCheck) => (
                          <th class={`${tableClasses.headCell} w-10`}>
                            <CheckboxControl
                              label="Select all shown"
                              checked={allChecked()}
                              onCheckedChange={(checked) => onCheck()(visible(), checked)}
                            />
                          </th>
                        )}
                      </Show>
                      <th class={tableClasses.headCell}>Name</th>
                      <th class={`${tableClasses.headCell} hidden sm:table-cell`}>Type</th>
                      <th class={`${tableClasses.headCell} hidden lg:table-cell`}>Tags</th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>Size</th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>Uploaded</th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={visible()}>
                      {(asset) => (
                        <tr
                          class={`${tableClasses.row} relative [&_img]:[-webkit-user-drag:none]`}
                          draggable={props.onCheck ? "true" : undefined}
                          onDragStart={(event) => startDrag(event, asset)}
                        >
                          <Show when={props.onCheck}>
                            {(onCheck) => (
                              <td class={`${tableClasses.cell} relative z-10 w-10`}>
                                <CheckboxControl
                                  label={`Select ${asset.fileName}`}
                                  checked={isChecked(asset)}
                                  onCheckedChange={(checked) => onCheck()([asset], checked)}
                                />
                              </td>
                            )}
                          </Show>
                          <td class={tableClasses.cell}>
                            <span class="flex min-w-0 items-center gap-3">
                              <AssetThumb
                                asset={asset}
                                class="size-9 shrink-0 rounded-md ring-1 ring-line"
                              />
                              <button
                                type="button"
                                aria-pressed={pressed(asset)}
                                disabled={props.unavailable?.(asset) !== undefined}
                                onClick={() => props.onChoose(asset)}
                                title={props.unavailable?.(asset) ?? asset.fileName}
                                class="min-w-0 truncate rounded-sm text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset disabled:cursor-not-allowed disabled:text-muted"
                              >
                                {asset.fileName}
                              </button>
                              <Show when={asset.visibility !== "public"}>
                                <Icon
                                  name="key"
                                  class="size-3.5 shrink-0 text-muted"
                                  label={
                                    asset.visibility === "private"
                                      ? "Private"
                                      : "Private until published"
                                  }
                                />
                              </Show>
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
                            class={`${tableClasses.cell} hidden max-w-56 truncate text-[0.8125rem] text-muted lg:table-cell`}
                          >
                            {asset.tags.join(", ")}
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
