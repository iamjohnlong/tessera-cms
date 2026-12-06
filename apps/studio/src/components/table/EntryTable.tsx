import { Link } from "@tanstack/solid-router";
import type { ModelDef } from "@tessera/core";
import { CheckboxControl, tableClasses } from "@tessera/ui";
import { For, Show } from "solid-js";
import { entryTitle } from "~/components/entries/EntryEditor";
import type { Id } from "~/lib/convex";
import { FieldCell, type Row, SystemCell } from "./cells";
import { columnLabel, columnOf } from "./ViewControls";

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
  empty: string;
}) {
  const isSelected = (id: Id<"entries">) => props.selected.includes(id);
  // "all", "some" or "none" of the loaded rows; read by <Show> so pending rows suspend instead
  // of reaching the checkbox, which reads its state once outside a tracking scope.
  const selection = () => {
    const count = props.rows.filter((row) => isSelected(row.id)).length;
    return count === 0 ? "none" : count === props.rows.length ? "all" : "some";
  };
  return (
    <div class="overflow-x-auto rounded-lg border border-line">
      <table
        class={`${tableClasses.table} border-0`}
        aria-label={`${props.model.displayName} entries`}
      >
        <thead class={tableClasses.head}>
          <tr>
            <th class={`${tableClasses.headCell} w-8`}>
              <Show when={selection()} keyed>
                {(state) => (
                  <CheckboxControl
                    label="Select all loaded entries"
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
                <th class={`${tableClasses.headCell} whitespace-nowrap`}>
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
                <td colspan={props.columns.length + 1} class="px-3 py-6 text-center text-muted">
                  {props.empty}
                </td>
              </tr>
            }
          >
            {(row) => (
              <tr
                class={`${tableClasses.row} ${isSelected(row.id) ? "bg-indigo-50/60 dark:bg-indigo-950/30" : ""}`}
              >
                <td class={`${tableClasses.cell} w-8`}>
                  <CheckboxControl
                    label={`Select ${entryTitle(props.model, row.data)}`}
                    checked={isSelected(row.id)}
                    onCheckedChange={(checked) => props.onSelect([row.id], checked)}
                  />
                </td>
                <For each={props.columns}>
                  {(key, index) => {
                    const column = () => columnOf(props.model, key);
                    return (
                      <td class={`${tableClasses.cell} max-w-80 align-top`}>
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
                              class="font-medium hover:underline"
                            >
                              {entryTitle(props.model, row.data)}
                            </Link>
                          }
                        >
                          <Show when={column()}>
                            {(current) => {
                              const value = current();
                              return typeof value === "string" ? (
                                <SystemCell column={value} row={row} />
                              ) : (
                                <FieldCell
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
