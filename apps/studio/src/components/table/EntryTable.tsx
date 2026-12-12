import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import type { ModelDef } from "@tessera-cms/core";
import { CheckboxControl, Icon, Skeleton, tableClasses } from "@tessera-cms/ui";
import { createMemo, For, Loading, Show } from "solid-js";
import { AppFieldCell } from "~/components/apps/AppLocations";
import { AssetThumb } from "~/components/assets/AssetThumb";
import { entryTitle } from "~/components/entries/EntryEditor";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { type Row, SystemCell } from "./cells";
import { columnLabel, columnOf } from "./ViewControls";

const ROW_CELL = "px-4 py-3 align-middle";
const CHECK_CELL = "w-11 py-3 pe-0 ps-4 align-middle leading-none *:align-middle";
const PRIORITY = [tableClasses.hideBelow.md, tableClasses.hideBelow.lg, tableClasses.hideBelow.xl];

/**
 * Column priority: the title (first) column and the status column always show; the other
 * columns hide one by one as the table gets narrower, so the table doesn't scroll sideways.
 */
const priorityClasses = (columns: string[]): Record<string, string> => {
  const classes: Record<string, string> = {};
  let rank = 0;
  for (const [index, key] of columns.entries()) {
    if (index === 0 || key === "stages") continue;
    classes[key] = PRIORITY[Math.min(rank, PRIORITY.length - 1)] ?? "";
    rank += 1;
  }
  return classes;
};

/**
 * Entries as rows with the view's columns. The first column opens the entry; field cells can
 * be edited in place when `editable`. Rows can be selected for bulk actions.
 */
export function EntryTable(props: {
  slug: string;
  model: ModelDef;
  rows: Row[];
  columns: string[];
  locale: string;
  editable: boolean;
  selected: Id<"entries">[];
  onSelect: (ids: Id<"entries">[], selected: boolean) => void;
  empty: JSX.Element;
}) {
  const isSelected = (id: Id<"entries">) => props.selected.includes(id);
  // "all", "some" or "none" of the loaded rows; read by <Show> so pending rows suspend instead
  // of reaching the checkbox, which reads its state once outside a tracking scope.
  const selection = () => {
    const count = props.rows.filter((row) => isSelected(row.id)).length;
    return count === 0 ? "none" : count === props.rows.length ? "all" : "some";
  };
  // Shift with a click (or Space) selects or clears every row from the last row toggled to this
  // one. The checkbox reports only its new state, so the cell notes whether Shift was held.
  let anchor: Id<"entries"> | null = null;
  let shiftHeld = false;
  const noteShift = (event: MouseEvent | KeyboardEvent) => {
    shiftHeld = event.shiftKey;
  };
  const toggleRow = (id: Id<"entries">, checked: boolean) => {
    const ids = props.rows.map((row) => row.id);
    const to = ids.indexOf(id);
    const from = anchor ? ids.indexOf(anchor) : -1;
    props.onSelect(
      shiftHeld && from !== -1 && to !== -1
        ? ids.slice(Math.min(from, to), Math.max(from, to) + 1)
        : [id],
      checked,
    );
    anchor = id;
    shiftHeld = false;
  };
  // The model's first field that holds images; its first file leads each row's title.
  const imageField = () =>
    props.model.fields.find(
      (field) =>
        field.type === "asset" &&
        (field.config?.allowedMimeTypes?.length
          ? field.config.allowedMimeTypes.some((type) => type.startsWith("image"))
          : true),
    );
  const priority = createMemo(() => priorityClasses(props.columns));
  return (
    <div class={tableClasses.scroller}>
      <table
        class={tableClasses.table}
        aria-label={t("entryTable.entries", { displayName: props.model.displayName })}
      >
        <thead class={tableClasses.head}>
          <tr>
            <th class={`${CHECK_CELL} py-2.5`}>
              <Show when={selection()} keyed>
                {(state) => (
                  <CheckboxControl
                    label={t("entryTable.selectAllLoadedEntries")}
                    checked={state === "all" ? true : state === "some" ? "indeterminate" : false}
                    disabled={props.rows.length === 0}
                    onCheckedChange={(checked) =>
                      props.onSelect(
                        props.rows.map((row) => row.id),
                        checked,
                      )
                    }
                  />
                )}
              </Show>
            </th>
            <For each={props.columns}>
              {(key) => (
                <th class={`${tableClasses.headCell} ${priority()[key] ?? ""}`}>
                  {columnLabel(props.model, key)}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For
            each={props.rows}
            fallback={
              <tr>
                <td colspan={props.columns.length + 1}>{props.empty}</td>
              </tr>
            }
          >
            {(row) => (
              <tr
                class={`${tableClasses.row} ${isSelected(row.id) ? "bg-brand-soft hover:bg-brand-soft" : ""}`}
              >
                <td class={CHECK_CELL} onPointerDown={noteShift} onKeyDown={noteShift}>
                  <CheckboxControl
                    label={t("entryTable.select", {
                      entryTitle: entryTitle(props.model, row.data),
                    })}
                    checked={isSelected(row.id)}
                    onCheckedChange={(checked) => toggleRow(row.id, checked)}
                  />
                </td>
                <For each={props.columns}>
                  {(key, index) => {
                    const column = () => columnOf(props.model, key);
                    return (
                      <td
                        class={`${ROW_CELL} ${index() === 0 ? "max-w-md min-w-40 @md/table:min-w-56" : `max-w-80 min-w-24 text-[0.8125rem] ${priority()[key] ?? ""}`}`}
                      >
                        <Show
                          when={index() !== 0}
                          fallback={
                            <Link
                              to="/projects/$slug/content/$modelApiId/$entryId"
                              params={{
                                slug: props.slug,
                                modelApiId: props.model.apiId,
                                entryId: row.id,
                              }}
                              search={(prev) => ({ env: prev.env ?? "main", locale: props.locale })}
                              class="group/title -my-1 flex min-w-0 items-center gap-3 rounded-md py-1 font-medium text-ink outline-none focus-visible:ring-2 focus-visible:ring-brand/40"
                            >
                              <Show when={imageField()}>
                                {(field) => <RowThumb value={row.data[field().apiId]} />}
                              </Show>
                              {/* Clamped rather than truncated: the title column can shrink to fit narrow tables. */}
                              <span
                                class="line-clamp-1 [overflow-wrap:anywhere] group-hover/title:text-brand"
                                title={entryTitle(props.model, row.data)}
                              >
                                {entryTitle(props.model, row.data)}
                              </span>
                            </Link>
                          }
                        >
                          <Show when={column()}>
                            {(current) => {
                              const value = current();
                              return typeof value === "string" ? (
                                <SystemCell column={value} row={row} />
                              ) : (
                                // Apps: a field's table-cell location, if its app has one.
                                <AppFieldCell
                                  model={props.model}
                                  field={value}
                                  row={row}
                                  locale={props.locale}
                                  editable={props.editable}
                                />
                              );
                            }}
                          </Show>
                        </Show>
                      </td>
                    );
                  }}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

const THUMB = "size-8 shrink-0 rounded-md ring-1 ring-line ring-inset";

/** The tile shown when a row has no image, so titles stay aligned. */
function EmptyThumb() {
  return (
    <span
      aria-hidden="true"
      class={`${THUMB} flex items-center justify-center bg-slate-50 text-slate-300 dark:bg-white/[0.03] dark:text-slate-600`}
    >
      <Icon name="image" class="size-3.5" />
    </span>
  );
}

/** The first file of the row's image field. */
function RowThumb(props: { value: unknown }) {
  const workspace = useWorkspace();
  const id = () => {
    const value = Array.isArray(props.value) ? props.value[0] : props.value;
    return typeof value === "string" ? value : undefined;
  };
  return (
    <Show when={id()} fallback={<EmptyThumb />}>
      {(assetId) => {
        const found = useQuery(() =>
          convexQuery(api.assets.getMany, {
            environmentId: workspace().environment._id,
            assetIds: [assetId()],
          }),
        );
        return (
          <Loading fallback={<Skeleton class={THUMB} />}>
            <Show when={found.data[0]} fallback={<EmptyThumb />}>
              {(asset) => <AssetThumb asset={asset()} class={THUMB} />}
            </Show>
          </Loading>
        );
      }}
    </Show>
  );
}

/** Placeholder rows under the real column headings while the first page loads. */
export function EntryTableSkeleton(props: { labels: string[] }) {
  return (
    <div class={tableClasses.scroller} role="status" aria-label={t("entryTable.loadingEntries")}>
      <table class={tableClasses.table}>
        <thead class={tableClasses.head}>
          <tr>
            <th class={`${CHECK_CELL} py-2.5`}>
              <Skeleton class="size-4 rounded" />
            </th>
            <For each={props.labels}>
              {(label, index) => (
                <th
                  class={`${tableClasses.headCell} ${index() === 0 || index() === props.labels.length - 1 ? "" : tableClasses.hideBelow.md}`}
                >
                  {label}
                </th>
              )}
            </For>
          </tr>
        </thead>
        <tbody>
          <For each={["w-3/5", "w-2/5", "w-1/2", "w-1/3", "w-7/12", "w-5/12"]}>
            {(width) => (
              <tr class={tableClasses.row}>
                <td class={CHECK_CELL}>
                  <Skeleton class="size-4 rounded" />
                </td>
                <For each={props.labels}>
                  {(_, index) => (
                    <td
                      class={`${ROW_CELL} ${index() === 0 || index() === props.labels.length - 1 ? "" : tableClasses.hideBelow.md}`}
                    >
                      <Skeleton class={index() === 0 ? `h-4 ${width}` : "h-3.5 w-20"} />
                    </td>
                  )}
                </For>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}
