import {
  type FieldDef,
  type FilterOp,
  filterOpsFor,
  isSortable,
  type ModelDef,
  SYSTEM_COLUMNS,
  type SystemColumn,
  type TableFilter,
  type TableSort,
} from "@tessera/core";
import { Button, Icon, SelectField, SwitchField, TextField } from "@tessera/ui";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/solid/menu";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Show } from "solid-js";
import type { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { SYSTEM_LABELS, useEnumLabels } from "./cells";

export type View = FunctionReturnType<typeof api.views.list>[number];

const OP_LABELS: Record<FilterOp, string> = {
  eq: "is",
  neq: "is not",
  contains: "contains",
  notContains: "doesn't contain",
  gt: "is after / above",
  gte: "is at least",
  lt: "is before / below",
  lte: "is at most",
  empty: "is empty",
  notEmpty: "is not empty",
};

const isSystem = (key: string): key is SystemColumn =>
  SYSTEM_COLUMNS.some((column) => column === key);

/** A column or filter key's field, or the system column it names. */
export const columnOf = (model: ModelDef, key: string): FieldDef | SystemColumn | undefined =>
  isSystem(key) ? key : model.fields.find((field) => field.id === key);

export const columnLabel = (model: ModelDef, key: string): string => {
  const column = columnOf(model, key);
  return column === undefined
    ? key
    : typeof column === "string"
      ? SYSTEM_LABELS[column]
      : column.displayName;
};

/** "All entries" and the saved views; views with a group are listed in a menu named after it. */
export function ViewTabs(props: {
  views: View[];
  activeId: string | null;
  onSelect: (id: string | null) => void;
}) {
  const ungrouped = () => props.views.filter((view) => !view.group);
  const groups = () => [
    ...new Set(props.views.flatMap((view) => (view.group ? [view.group] : []))),
  ];
  const tabClass = (active: boolean) =>
    `rounded-md px-2.5 py-1 text-sm ${active ? "bg-slate-200 font-medium dark:bg-slate-800" : "text-muted hover:bg-slate-100 dark:hover:bg-slate-900"}`;
  return (
    <nav class="flex flex-wrap items-center gap-1" aria-label="Views">
      <button
        type="button"
        class={tabClass(props.activeId === null)}
        aria-current={props.activeId === null ? "page" : undefined}
        onClick={() => props.onSelect(null)}
      >
        All entries
      </button>
      <For each={ungrouped()}>
        {(view) => (
          <button
            type="button"
            class={tabClass(props.activeId === view._id)}
            aria-current={props.activeId === view._id ? "page" : undefined}
            onClick={() => props.onSelect(view._id)}
          >
            {view.name}
            <Show when={!view.shared}>
              <span class="ml-1 text-xs text-muted">(personal)</span>
            </Show>
          </button>
        )}
      </For>
      <For each={groups()}>
        {(group) => {
          const views = () => props.views.filter((view) => view.group === group);
          const active = () => views().find((view) => view._id === props.activeId);
          return (
            <Menu>
              <MenuTrigger
                // The trigger is sized as an icon button by default; this one holds text.
                class={`h-auto w-auto items-center ${tabClass(active() !== undefined)}`}
                aria-label={`${group} views`}
              >
                {active() ? `${group}: ${active()?.name}` : group}
                <Icon name="chevronsUpDown" class="size-3.5" />
              </MenuTrigger>
              <MenuContent align="start">
                <For each={views()}>
                  {(view) => (
                    <MenuItem onSelect={() => props.onSelect(view._id)}>
                      {view.name}
                      {view.shared ? "" : " (personal)"}
                    </MenuItem>
                  )}
                </For>
              </MenuContent>
            </Menu>
          );
        }}
      </For>
    </nav>
  );
}

/** Chooses the table's columns and their order. */
export function ColumnsControl(props: {
  model: ModelDef;
  columns: string[];
  onChange: (columns: string[]) => void;
}) {
  const all = () => [...props.model.fields.map((field) => field.id), ...SYSTEM_COLUMNS];
  const hidden = () => all().filter((key) => !props.columns.includes(key));
  const move = (index: number, by: number) => {
    const next = [...props.columns];
    const [key] = next.splice(index, 1);
    if (key === undefined) return;
    next.splice(index + by, 0, key);
    props.onChange(next);
  };
  return (
    <Popover>
      <PopoverTrigger>Columns ({props.columns.length})</PopoverTrigger>
      <PopoverContent class="flex max-h-[70dvh] w-80 flex-col gap-3 overflow-y-auto">
        <PopoverTitle class="text-sm font-semibold">Columns</PopoverTitle>
        <ol class="m-0 flex list-none flex-col gap-1 p-0" aria-label="Shown columns">
          <For each={props.columns}>
            {(key, index) => (
              <li class="flex items-center gap-1 text-sm">
                <span class="min-w-0 flex-1 truncate">{columnLabel(props.model, key)}</span>
                <Button
                  variant="outline"
                  aria-label={`Move ${columnLabel(props.model, key)} left`}
                  disabled={index() === 0}
                  onClick={() => move(index(), -1)}
                >
                  ↑
                </Button>
                <Button
                  variant="outline"
                  aria-label={`Move ${columnLabel(props.model, key)} right`}
                  disabled={index() === props.columns.length - 1}
                  onClick={() => move(index(), 1)}
                >
                  ↓
                </Button>
                <Button
                  variant="outline"
                  aria-label={`Hide ${columnLabel(props.model, key)}`}
                  disabled={props.columns.length === 1}
                  onClick={() => props.onChange(props.columns.filter((column) => column !== key))}
                >
                  Hide
                </Button>
              </li>
            )}
          </For>
        </ol>
        <Show when={hidden().length > 0}>
          <div class="flex flex-col gap-1">
            <span class="text-xs font-medium text-muted">Hidden</span>
            <ul class="m-0 flex list-none flex-wrap gap-1 p-0" aria-label="Hidden columns">
              <For each={hidden()}>
                {(key) => (
                  <li>
                    <button
                      type="button"
                      class="rounded-md border border-line px-2 py-0.5 text-xs hover:border-indigo-500"
                      aria-label={`Show ${columnLabel(props.model, key)}`}
                      onClick={() => props.onChange([...props.columns, key])}
                    >
                      + {columnLabel(props.model, key)}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Show>
      </PopoverContent>
    </Popover>
  );
}

/** Sorts by when entries changed or were created, or by a filterable field. */
export function SortControl(props: {
  model: ModelDef;
  sort: TableSort;
  onChange: (sort: TableSort) => void;
}) {
  const options = () => [
    { value: "updatedAt", label: "Updated" },
    { value: "createdAt", label: "Created" },
    ...props.model.fields
      .filter(isSortable)
      .map((field) => ({ value: field.id, label: field.displayName })),
  ];
  return (
    <div class="flex items-end gap-1">
      <div class="w-44">
        <SelectField
          label="Sort by"
          options={options()}
          value={props.sort.field}
          onValueChange={(field) => {
            if (field) props.onChange({ ...props.sort, field });
          }}
        />
      </div>
      <Button
        variant="outline"
        aria-label={
          props.sort.direction === "asc"
            ? "Ascending; switch to descending"
            : "Descending; switch to ascending"
        }
        onClick={() =>
          props.onChange({
            ...props.sort,
            direction: props.sort.direction === "asc" ? "desc" : "asc",
          })
        }
      >
        {props.sort.direction === "asc" ? "↑ Asc" : "↓ Desc"}
      </Button>
    </div>
  );
}

/** Edits the filters in a draft and applies them together. */
export function FiltersControl(props: {
  model: ModelDef;
  filters: TableFilter[];
  onApply: (filters: TableFilter[]) => void;
}) {
  const [draft, setDraft] = createSignal<TableFilter[]>([]);
  const [open, setOpen] = createSignal(false);
  const keys = () => [
    ...props.model.fields
      .filter((field) => filterOpsFor(field).length > 0)
      .map((field) => field.id),
    "updatedAt",
    "createdAt",
    "publishedAt",
    "stages",
  ];
  const opsOf = (key: string) => {
    const column = columnOf(props.model, key);
    return column === undefined ? [] : filterOpsFor(column);
  };
  const setAt = (index: number, filter: TableFilter) =>
    setDraft(draft().map((item, i) => (i === index ? filter : item)));

  return (
    <Popover
      open={open()}
      onOpenChange={(next) => {
        if (next) setDraft(props.filters);
        setOpen(next);
      }}
    >
      <PopoverTrigger>
        Filters{props.filters.length > 0 ? ` (${props.filters.length})` : ""}
      </PopoverTrigger>
      <PopoverContent class="flex max-h-[75dvh] w-[34rem] max-w-[95vw] flex-col gap-3 overflow-y-auto">
        <PopoverTitle class="text-sm font-semibold">Filters</PopoverTitle>
        <Show
          when={draft().length > 0}
          fallback={<p class="m-0 text-sm text-muted">No filters: every entry is listed.</p>}
        >
          <ol class="m-0 flex list-none flex-col gap-3 p-0" aria-label="Filters">
            <For each={draft()}>
              {(filter, index) => (
                <li class="flex flex-wrap items-end gap-2 rounded-lg border border-line p-2">
                  <div class="w-40">
                    <SelectField
                      label="Field"
                      options={keys().map((key) => ({
                        value: key,
                        label: columnLabel(props.model, key),
                      }))}
                      value={filter.field}
                      onValueChange={(field) => {
                        if (field)
                          setAt(index(), { field, op: opsOf(field)[0] ?? "eq", value: null });
                      }}
                    />
                  </div>
                  <div class="w-40">
                    <SelectField
                      label="Condition"
                      options={opsOf(filter.field).map((op) => ({
                        value: op,
                        label: OP_LABELS[op],
                      }))}
                      value={filter.op}
                      onValueChange={(op) => {
                        const next = opsOf(filter.field).find((candidate) => candidate === op);
                        if (next) setAt(index(), { ...filter, op: next });
                      }}
                    />
                  </div>
                  <Show when={filter.op !== "empty" && filter.op !== "notEmpty"}>
                    <div class="min-w-32 flex-1">
                      <FilterValue
                        model={props.model}
                        filter={filter}
                        onChange={(value) => setAt(index(), { ...filter, value })}
                      />
                    </div>
                  </Show>
                  <Button
                    variant="outline"
                    aria-label={`Remove filter ${index() + 1}`}
                    onClick={() => setDraft(draft().filter((_, i) => i !== index()))}
                  >
                    Remove
                  </Button>
                </li>
              )}
            </For>
          </ol>
        </Show>
        <div class="flex justify-between gap-2">
          <Button
            variant="outline"
            onClick={() => {
              const field = keys()[0] ?? "updatedAt";
              setDraft([...draft(), { field, op: opsOf(field)[0] ?? "eq", value: null }]);
            }}
          >
            Add filter
          </Button>
          <div class="flex gap-2">
            <PopoverClose>Cancel</PopoverClose>
            <Button
              variant="solid"
              onClick={() => {
                props.onApply(draft());
                setOpen(false);
              }}
            >
              Apply
            </Button>
          </div>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** The value a filter compares with, typed for its field. */
function FilterValue(props: {
  model: ModelDef;
  filter: TableFilter;
  onChange: (value: string | number | boolean | null) => void;
}) {
  const workspace = useWorkspace();
  const enums = useEnumLabels();
  const column = () => columnOf(props.model, props.filter.field);
  const text = () =>
    props.filter.value === null || props.filter.value === undefined
      ? ""
      : String(props.filter.value);
  const inputClass =
    "w-full rounded-md border border-line bg-white px-2 py-1.5 text-sm dark:bg-slate-950";
  const kind = () => {
    const current = column();
    if (current === "stages") return "stage";
    if (typeof current === "string") return "date";
    if (!current) return "text";
    if (current.type === "boolean") return "boolean";
    if (current.type === "enum") return "enum";
    if (current.type === "int" || current.type === "float") return "number";
    if (current.type === "date" || current.type === "datetime") return "date";
    return "text";
  };
  const options = () => {
    const current = column();
    if (kind() === "stage")
      return workspace().environment.stages.map((stage) => ({
        value: stage.apiId,
        label: stage.displayName,
      }));
    if (kind() === "boolean")
      return [
        { value: "true", label: "Yes" },
        { value: "false", label: "No" },
      ];
    if (kind() === "enum" && current && typeof current !== "string") {
      return enums(current).values.map((value) => ({
        value: value.apiId,
        label: value.displayName,
      }));
    }
    return [];
  };
  return (
    <Show
      when={options().length > 0}
      fallback={
        <label class="flex flex-col gap-1.5 text-sm font-medium">
          Value
          <input
            class={inputClass}
            type={kind() === "number" ? "number" : kind() === "date" ? "date" : "text"}
            value={text()}
            onChange={(event) => {
              const raw = event.currentTarget.value;
              props.onChange(kind() === "number" ? (raw === "" ? null : Number(raw)) : raw);
            }}
          />
        </label>
      }
    >
      <SelectField
        label="Value"
        options={options()}
        value={text() || null}
        onValueChange={(value) => props.onChange(kind() === "boolean" ? value === "true" : value)}
      />
    </Show>
  );
}

/** Saves the table's settings as a new view. */
export function SaveViewControl(props: {
  canShare: boolean;
  groups: string[];
  onSave: (view: { name: string; group: string; shared: boolean }) => Promise<boolean>;
}) {
  const [open, setOpen] = createSignal(false);
  const [name, setName] = createSignal("");
  const [group, setGroup] = createSignal("");
  const [shared, setShared] = createSignal(false);
  return (
    <Popover
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          setName("");
          setGroup("");
          setShared(false);
        }
        setOpen(next);
      }}
    >
      <PopoverTrigger>Save as view…</PopoverTrigger>
      <PopoverContent class="flex w-80 flex-col gap-3">
        <PopoverTitle class="text-sm font-semibold">Save as view</PopoverTitle>
        <TextField label="Name" value={name()} onValueChange={setName} />
        <TextField
          label="Group"
          description={
            props.groups.length > 0
              ? `Optional. Existing: ${props.groups.join(", ")}`
              : "Optional: views in a group are listed together."
          }
          value={group()}
          onValueChange={setGroup}
        />
        <Show when={props.canShare}>
          <SwitchField
            label="Share with everyone"
            description="Otherwise only you see it."
            checked={shared()}
            onCheckedChange={setShared}
          />
        </Show>
        <div class="flex justify-end gap-2">
          <PopoverClose>Cancel</PopoverClose>
          <Button
            variant="solid"
            onClick={() =>
              void props
                .onSave({ name: name(), group: group(), shared: shared() })
                .then((saved) => {
                  if (saved) setOpen(false);
                })
            }
          >
            Save view
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  );
}

/** Actions on the saved view being shown. */
export function ViewMenu(props: {
  view: View;
  canShare: boolean;
  onRename: () => void;
  onToggleShared: () => void;
  onDelete: () => void;
}) {
  return (
    <Menu>
      <MenuTrigger aria-label={`Actions for view ${props.view.name}`}>
        <Icon name="ellipsis" class="size-4" />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={props.onRename}>Rename or regroup…</MenuItem>
        <Show when={props.canShare}>
          <MenuItem onSelect={props.onToggleShared}>
            {props.view.shared ? "Make personal" : "Share with everyone"}
          </MenuItem>
        </Show>
        <MenuSeparator />
        <MenuItem onSelect={props.onDelete}>Delete view</MenuItem>
      </MenuContent>
    </Menu>
  );
}
