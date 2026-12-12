import type { JSX } from "@solidjs/web";
import { createPaginatedQuery } from "@tessera-cms/convex-solid";
import type { AssetKind } from "@tessera-cms/core";
import {
  Badge,
  Button,
  CheckboxControl,
  EmptyState,
  Icon,
  IconButton,
  RelativeTime,
  Skeleton,
  Toolbar,
  tableClasses,
} from "@tessera-cms/ui";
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
import { t } from "~/i18n";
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
  {
    value: "all",
    get label() {
      return t("assetLibrary.all");
    },
  },
  {
    value: "image",
    get label() {
      return t("assetLibrary.images");
    },
  },
  {
    value: "video",
    get label() {
      return t("assetLibrary.videos");
    },
  },
  {
    value: "audio",
    get label() {
      return t("common.audio");
    },
  },
  {
    value: "document",
    get label() {
      return t("common.documents");
    },
  },
  {
    value: "other",
    get label() {
      return t("assetLibrary.other");
    },
  },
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
  /**
   * Opens an asset's details. Given (in pickers, where a click selects), each asset gets its
   * own small details button.
   */
  onDetails?: (asset: AssetView) => void;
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
      <Toolbar label={t("assetLibrary.assetFilters")}>
        <span class="relative w-full sm:w-64">
          <Icon
            name="search"
            class="pointer-events-none absolute top-1/2 start-2.5 size-4 -translate-y-1/2 text-muted"
          />
          <Input
            type="search"
            aria-label={t("assetLibrary.searchAssets")}
            placeholder={t("assetLibrary.searchAssets2")}
            value={filters.text()}
            onValueChange={(value) => filters.setText(value)}
            class="h-8 w-full ps-8 text-[0.8125rem]"
          />
        </span>
        <Show when={kindFilters().length > 2}>
          {/* Phones get a select: the type buttons don't fit beside each other there. */}
          <SegmentedControl<KindFilter>
            aria-label={t("assetLibrary.fileType")}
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
              aria-label={t("assetLibrary.fileType")}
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
          aria-label={t("assetLibrary.layout")}
          value={layout()}
          onValueChange={(value) => value && setLayout(value)}
          class="ms-auto"
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem
            value="grid"
            aria-label={t("assetLibrary.grid")}
            title={t("assetLibrary.grid")}
          >
            <Icon name="layoutGrid" />
          </SegmentedControlItem>
          <SegmentedControlItem value="list" aria-label={t("common.list")} title={t("common.list")}>
            <Icon name="list" />
          </SegmentedControlItem>
        </SegmentedControl>
      </Toolbar>
      <Show
        when={assets.status() !== "LoadingFirstPage"}
        fallback={
          <div role="status">
            <span class="sr-only">{t("assetLibrary.loadingAssets")}</span>
            <Show
              when={layout() === "list"}
              fallback={
                <div class="grid grid-cols-[repeat(auto-fill,minmax(10.5rem,1fr))] gap-3">
                  <For each={["w-3/4", "w-2/3", "w-4/5", "w-1/2", "w-3/5", "w-2/3"]}>
                    {(width) => (
                      <div class="flex flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
                        <Skeleton class="aspect-[4/3] w-full rounded-none" />
                        <div class="flex flex-col gap-1 border-t border-line px-3 py-2.5">
                          <Skeleton class={`my-[3px] h-3.5 ${width}`} />
                          <Skeleton class="h-5 w-20" />
                        </div>
                      </div>
                    )}
                  </For>
                </div>
              }
            >
              <div class={tableClasses.frame}>
                <table class={tableClasses.table}>
                  <thead class={tableClasses.head}>
                    <tr>
                      <Show when={props.onCheck}>
                        <th class={`${tableClasses.headCell} w-10`}>
                          <Skeleton class="size-4 rounded" />
                        </th>
                      </Show>
                      <th class={tableClasses.headCell}>{t("common.name")}</th>
                      <th class={`${tableClasses.headCell} hidden sm:table-cell`}>
                        {t("common.type")}
                      </th>
                      <th class={`${tableClasses.headCell} hidden lg:table-cell`}>
                        {t("common.tags")}
                      </th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>
                        {t("assetLibrary.size")}
                      </th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>
                        {t("common.uploaded")}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <For each={["w-48", "w-40", "w-56", "w-36", "w-44"]}>
                      {(width) => (
                        <tr class="border-b border-line last:border-b-0">
                          <Show when={props.onCheck}>
                            <td class={`${tableClasses.cell} w-10`}>
                              <Skeleton class="size-4 rounded" />
                            </td>
                          </Show>
                          <td class={tableClasses.cell}>
                            <span class="flex items-center gap-3">
                              <Skeleton class="size-9 shrink-0 rounded-md" />
                              <Skeleton class={`h-3.5 max-w-full ${width}`} />
                            </span>
                          </td>
                          <td class={`${tableClasses.cell} hidden sm:table-cell`}>
                            <Skeleton class="h-5 w-14" />
                          </td>
                          <td class={`${tableClasses.cell} hidden lg:table-cell`}>
                            <Skeleton class="h-3.5 w-20" />
                          </td>
                          <td class={`${tableClasses.cell} hidden md:table-cell`}>
                            <Skeleton class="h-3.5 w-24" />
                          </td>
                          <td class={`${tableClasses.cell} hidden md:table-cell`}>
                            <Skeleton class="h-3.5 w-20" />
                          </td>
                        </tr>
                      )}
                    </For>
                  </tbody>
                </table>
              </div>
            </Show>
          </div>
        }
      >
        <Show
          when={visible().length > 0}
          fallback={
            <div class="rounded-xl border border-dashed border-zinc-300 bg-surface dark:border-zinc-700">
              <EmptyState
                icon={isFiltered(filters) ? "search" : "image"}
                title={
                  isFiltered(filters)
                    ? t("assetLibrary.noAssetsMatch")
                    : t("assetLibrary.noAssetsYet")
                }
                description={
                  isFiltered(filters)
                    ? t("assetLibrary.tryAnotherSearchFolderOrFilter")
                    : t("assetLibrary.uploadImagesVideosAndDocumentsDrop")
                }
                action={
                  isFiltered(filters) ? (
                    <Button size="sm" onClick={() => clearFilters(filters)}>
                      {t("common.clearFilters")}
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
                aria-label={t("common.assets")}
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
                        class={`group flex w-full flex-col overflow-hidden rounded-xl border bg-surface text-start shadow-xs transition-[border-color,box-shadow] outline-none hover:shadow-sm focus-visible:ring-2 focus-visible:ring-brand disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:shadow-xs ${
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
                            <span class="ms-auto inline-flex items-center gap-1">
                              {props.selected || props.onDetails
                                ? isSelected(asset)
                                  ? t("common.remove")
                                  : t("assetLibrary.select")
                                : t("common.open")}
                              <Icon name="arrowRight" class="size-3" />
                            </span>
                          </span>
                          <Show when={isSelected(asset)}>
                            <span class="absolute top-2 end-2 flex size-5 items-center justify-center rounded-full bg-brand text-white shadow-sm">
                              <Icon name="check" class="size-3" />
                            </span>
                          </Show>
                          <Show when={asset.visibility !== "public"}>
                            <span class="absolute end-2 bottom-2 flex items-center gap-1 rounded-md bg-black/60 px-1.5 py-0.5 text-[10px] font-medium text-white group-hover:opacity-0">
                              <Icon name="key" class="size-3" />
                              {asset.visibility === "private"
                                ? t("common.private")
                                : t("assetLibrary.untilPublished")}
                            </span>
                          </Show>
                        </span>
                        <span
                          class={`flex min-w-0 flex-col gap-1 border-t border-line py-2.5 ps-3 ${props.onDetails ? "pe-10" : "pe-3"}`}
                        >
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
                            class={`absolute top-2 start-2 flex rounded-md bg-surface/90 p-1 shadow-sm transition-opacity focus-within:opacity-100 group-hover/card:opacity-100 ${
                              (props.checked?.length ?? 0) > 0 ? "opacity-100" : "opacity-0"
                            }`}
                          >
                            <CheckboxControl
                              label={t("assetLibrary.select2", { fileName: asset.fileName })}
                              checked={isChecked(asset)}
                              onCheckedChange={(checked) => onCheck()([asset], checked)}
                            />
                          </span>
                        )}
                      </Show>
                      <Show when={props.onDetails}>
                        {(onDetails) => (
                          <IconButton
                            size="sm"
                            icon="eye"
                            class="absolute end-1.5 bottom-1.5"
                            label={t("assetField.detailsOf", { fileName: asset.fileName })}
                            onClick={() => onDetails()(asset)}
                          />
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
                              label={t("assetLibrary.selectAllShown")}
                              checked={allChecked()}
                              onCheckedChange={(checked) => onCheck()(visible(), checked)}
                            />
                          </th>
                        )}
                      </Show>
                      <th class={tableClasses.headCell}>{t("common.name")}</th>
                      <th class={`${tableClasses.headCell} hidden sm:table-cell`}>
                        {t("common.type")}
                      </th>
                      <th class={`${tableClasses.headCell} hidden lg:table-cell`}>
                        {t("common.tags")}
                      </th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>
                        {t("assetLibrary.size")}
                      </th>
                      <th class={`${tableClasses.headCell} hidden md:table-cell`}>
                        {t("common.uploaded")}
                      </th>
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
                                  label={t("assetLibrary.select2", { fileName: asset.fileName })}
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
                                class="min-w-0 truncate rounded-sm text-start font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-brand focus-visible:after:ring-inset disabled:cursor-not-allowed disabled:text-muted"
                              >
                                {asset.fileName}
                              </button>
                              <Show when={asset.visibility !== "public"}>
                                <Icon
                                  name="key"
                                  class="size-3.5 shrink-0 text-muted"
                                  label={
                                    asset.visibility === "private"
                                      ? t("common.private")
                                      : t("assetLibrary.privateUntilPublished")
                                  }
                                />
                              </Show>
                              <Show when={props.onDetails}>
                                {(onDetails) => (
                                  <IconButton
                                    size="sm"
                                    icon="eye"
                                    class="relative z-10 ms-auto shrink-0"
                                    label={t("assetField.detailsOf", { fileName: asset.fileName })}
                                    onClick={() => onDetails()(asset)}
                                  />
                                )}
                              </Show>
                              <Show when={isSelected(asset)}>
                                <Icon
                                  name="circleCheck"
                                  class="size-4 shrink-0 text-brand"
                                  label={t("assetLibrary.selected")}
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
                {t("common.loadMore")}
              </Button>
            </div>
          </Show>
        </Show>
      </Show>
    </div>
  );
}
