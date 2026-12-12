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
  TERM_WITHIN_PREFIX,
} from "@tessera-cms/core";
import {
  Button,
  CheckboxControl,
  Icon,
  IconButton,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera-cms/ui";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/solid/menu";
import {
  Popover,
  PopoverClose,
  PopoverContent,
  PopoverTitle,
  PopoverTrigger,
} from "@ui-sdk/solid/popover";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Match, Show, Switch } from "solid-js";
import { TermSelectField } from "~/components/taxonomies/TermPicker";
import { useModelWorkflow } from "~/components/workflows/workflowParts";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import type { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { SYSTEM_LABELS, useEnumLabels } from "./cells";

export type View = FunctionReturnType<typeof api.views.list>[number];

const OP_LABELS: Record<FilterOp, string> = {
  eq: "is",
  get neq() {
    return t("common.isNot");
  },
  contains: "contains",
  get notContains() {
    return t("viewControls.doesntContain");
  },
  get gt() {
    return t("viewControls.isAfterAbove");
  },
  get gte() {
    return t("viewControls.isAtLeast");
  },
  get lt() {
    return t("viewControls.isBeforeBelow");
  },
  get lte() {
    return t("viewControls.isAtMost");
  },
  get empty() {
    return t("viewControls.isEmpty");
  },
  get notEmpty() {
    return t("viewControls.isNotEmpty");
  },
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
    `inline-flex h-10 items-center gap-1.5 border-b-2 px-0.5 text-[0.8125rem] whitespace-nowrap transition-colors ${active ? "border-brand font-medium text-ink" : "border-transparent text-muted hover:text-ink"}`;
  const Personal = () => (
    <span class="rounded px-1 text-[11px] leading-4 font-normal text-muted ring-1 ring-line ring-inset">
      {t("viewControls.personal")}
    </span>
  );
  return (
    <nav
      class="-mb-px flex min-w-0 flex-wrap items-center gap-x-5"
      aria-label={t("viewControls.views")}
    >
      <button
        type="button"
        class={tabClass(props.activeId === null)}
        aria-current={props.activeId === null ? "page" : undefined}
        onClick={() => props.onSelect(null)}
      >
        {t("viewControls.allEntries")}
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
              <Personal />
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
                // Menu triggers are styled as buttons; this one reads as a tab.
                class={`w-auto rounded-none border-x-0 border-t-0 bg-transparent px-0.5 font-normal shadow-none hover:bg-transparent ${tabClass(active() !== undefined)}`}
                aria-label={t("viewControls.views2", { group })}
              >
                {active() ? `${group}: ${active()?.name}` : group}
                <Icon name="chevronDown" class="size-3.5 text-muted" />
              </MenuTrigger>
              <MenuContent align="start">
                <For each={views()}>
                  {(view) => (
                    <MenuItem onSelect={() => props.onSelect(view._id)}>
                      {view.name}
                      {view.shared ? "" : t("viewControls.personal2")}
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
  // Review workflows: the Step column is for models that follow a workflow.
  const workflow = useModelWorkflow(() => props.model.id);
  const all = () => [
    ...props.model.fields.map((field) => field.id),
    ...SYSTEM_COLUMNS.filter((column) => column !== "workflowStep" || workflow()),
  ];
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
      <PopoverTrigger
        data-size="sm"
        aria-label={t("viewControls.columnsShown", { count: props.columns.length })}
      >
        <Icon name="columns" class="size-3.5 text-muted" />
        <Trans
          message="viewControls.columns"
          values={{ countBadge: <CountBadge count={props.columns.length} /> }}
        />
      </PopoverTrigger>
      <PopoverContent class="flex max-h-[70dvh] w-72 flex-col gap-3 overflow-y-auto">
        <PopoverTitle class="text-[0.8125rem] font-semibold">
          {t("viewControls.columns2")}
        </PopoverTitle>
        <ol
          class="-mx-1 m-0 flex list-none flex-col p-0"
          aria-label={t("viewControls.shownColumns")}
        >
          <For each={props.columns}>
            {(key, index) => (
              <li class="flex items-center gap-0.5 rounded-md py-0.5 pe-0.5 ps-2 text-[0.8125rem] hover:bg-slate-100 dark:hover:bg-white/5">
                <span class="min-w-0 flex-1 truncate">{columnLabel(props.model, key)}</span>
                <IconButton
                  icon="arrowUp"
                  variant="ghost"
                  size="sm"
                  label={t("viewControls.moveLeft", { column: columnLabel(props.model, key) })}
                  disabled={index() === 0}
                  onClick={() => move(index(), -1)}
                />
                <IconButton
                  icon="arrowDown"
                  variant="ghost"
                  size="sm"
                  label={t("viewControls.moveRight", { column: columnLabel(props.model, key) })}
                  disabled={index() === props.columns.length - 1}
                  onClick={() => move(index(), 1)}
                />
                <IconButton
                  icon="x"
                  variant="ghost"
                  size="sm"
                  label={t("viewControls.hide", { column: columnLabel(props.model, key) })}
                  disabled={props.columns.length === 1}
                  onClick={() => props.onChange(props.columns.filter((column) => column !== key))}
                />
              </li>
            )}
          </For>
        </ol>
        <Show when={hidden().length > 0}>
          <div class="flex flex-col gap-1.5 border-t border-line pt-3">
            <span class="text-xs font-medium text-muted">{t("viewControls.hidden")}</span>
            <ul
              class="m-0 flex list-none flex-wrap gap-1.5 p-0"
              aria-label={t("viewControls.hiddenColumns")}
            >
              <For each={hidden()}>
                {(key) => (
                  <li>
                    <button
                      type="button"
                      class="inline-flex items-center gap-1 rounded-md border border-dashed border-line px-2 py-0.5 text-xs text-muted transition-colors hover:border-brand hover:text-ink"
                      aria-label={t("viewControls.show", { column: columnLabel(props.model, key) })}
                      onClick={() => props.onChange([...props.columns, key])}
                    >
                      <Icon name="plus" class="size-3" />
                      {columnLabel(props.model, key)}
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

/** A small count next to a toolbar button's label; `active` tints it. */
function CountBadge(props: { count: number; active?: boolean }) {
  return (
    <span
      aria-hidden="true"
      class={`min-w-4 rounded px-1 text-center text-[11px] leading-4 tabular-nums ${props.active ? "bg-brand-soft font-semibold text-brand" : "bg-slate-100 text-muted dark:bg-white/10"}`}
    >
      {props.count}
    </span>
  );
}

/** Sorts by when entries changed or were created, or by a filterable field. */
export function SortControl(props: {
  model: ModelDef;
  sort: TableSort;
  onChange: (sort: TableSort) => void;
}) {
  const options = () => [
    { value: "updatedAt", label: t("common.updated") },
    { value: "createdAt", label: t("common.created") },
    ...props.model.fields
      .filter(isSortable)
      .map((field) => ({ value: field.id, label: field.displayName })),
  ];
  return (
    <div class="flex items-center">
      <Select<string>
        value={props.sort.field}
        onValueChange={(field) => {
          if (typeof field === "string") props.onChange({ ...props.sort, field });
        }}
        itemToLabel={(value) => options().find((option) => option.value === value)?.label ?? value}
      >
        <SelectTrigger
          aria-label={t("viewControls.sortBy")}
          title={t("viewControls.sortBy")}
          class="h-7 min-w-0 gap-1.5 rounded-e-none px-2.5 text-xs font-medium"
        >
          <Icon name="arrowUpDown" class="size-3.5 shrink-0 text-muted" />
          <SelectValue />
          <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
        </SelectTrigger>
        <SelectContent>
          <For each={options()}>
            {(option) => <SelectItem value={option.value}>{option.label}</SelectItem>}
          </For>
        </SelectContent>
      </Select>
      <IconButton
        icon={props.sort.direction === "asc" ? "arrowUp" : "arrowDown"}
        size="sm"
        class="-ms-px rounded-s-none"
        label={
          props.sort.direction === "asc"
            ? t("viewControls.ascendingSwitchToDescending")
            : t("viewControls.descendingSwitchToAscending")
        }
        onClick={() =>
          props.onChange({
            ...props.sort,
            direction: props.sort.direction === "asc" ? "desc" : "asc",
          })
        }
      />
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
  const workflow = useModelWorkflow(() => props.model.id);
  const [open, setOpen] = createSignal(false);
  const keys = () => [
    ...props.model.fields
      .filter((field) => filterOpsFor(field).length > 0)
      .map((field) => field.id),
    "updatedAt",
    "createdAt",
    "publishedAt",
    "stages",
    // Review workflows: filter by step.
    ...(workflow() ? ["workflowStep"] : []),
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
      <PopoverTrigger
        data-size="sm"
        aria-label={
          props.filters.length > 0
            ? t("viewControls.filtersApplied", { count: props.filters.length })
            : t("viewControls.filters")
        }
      >
        <Icon
          name="filter"
          class={`size-3.5 ${props.filters.length > 0 ? "text-brand" : "text-muted"}`}
        />
        <span>{t("viewControls.filters")}</span>
        <Show when={props.filters.length > 0}>
          <CountBadge count={props.filters.length} active />
        </Show>
      </PopoverTrigger>
      <PopoverContent class="flex max-h-[75dvh] w-[34rem] max-w-[95vw] flex-col gap-3 overflow-y-auto">
        <PopoverTitle class="text-[0.8125rem] font-semibold">
          {t("viewControls.filters")}
        </PopoverTitle>
        <Show
          when={draft().length > 0}
          fallback={
            <p class="m-0 rounded-lg border border-dashed border-line px-3 py-4 text-center text-[0.8125rem] text-muted">
              {t("viewControls.noFiltersEveryEntryIsListed")}
            </p>
          }
        >
          <ol class="m-0 flex list-none flex-col gap-2 p-0" aria-label={t("viewControls.filters")}>
            <For each={draft()}>
              {(filter, index) => (
                <li class="flex flex-wrap items-end gap-2 rounded-lg border border-line bg-canvas/60 p-2.5">
                  <div class="w-36">
                    <SelectField
                      label={t("common.field")}
                      options={keys().map((key) => ({
                        value: key,
                        label: key === "stages" ? t("common.stage") : columnLabel(props.model, key),
                      }))}
                      value={filter.field}
                      onValueChange={(field) => {
                        if (field)
                          setAt(index(), { field, op: opsOf(field)[0] ?? "eq", value: null });
                      }}
                    />
                  </div>
                  <div class="w-36">
                    <SelectField
                      label={t("viewControls.condition")}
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
                    <div class="min-w-28 flex-1">
                      <FilterValue
                        model={props.model}
                        filter={filter}
                        onChange={(value) => setAt(index(), { ...filter, value })}
                      />
                    </div>
                  </Show>
                  <IconButton
                    icon="x"
                    variant="ghost"
                    label={t("viewControls.removeFilter", { value: index() + 1 })}
                    onClick={() => setDraft(draft().filter((_, i) => i !== index()))}
                  />
                </li>
              )}
            </For>
          </ol>
        </Show>
        <div class="flex justify-between gap-2 border-t border-line pt-3">
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              const field = keys()[0] ?? "updatedAt";
              setDraft([...draft(), { field, op: opsOf(field)[0] ?? "eq", value: null }]);
            }}
          >
            <Icon name="plus" class="size-3.5" />
            {t("viewControls.addFilter")}
          </Button>
          <div class="flex gap-2">
            <PopoverClose class="h-7 px-2.5 text-xs">{t("common.cancel")}</PopoverClose>
            <Button
              variant="solid"
              size="sm"
              onClick={() => {
                props.onApply(draft());
                setOpen(false);
              }}
            >
              {t("common.apply")}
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
  const workflow = useModelWorkflow(() => props.model.id);
  const text = () =>
    props.filter.value === null || props.filter.value === undefined
      ? ""
      : String(props.filter.value);
  const inputClass =
    "h-8 w-full rounded-md border border-line bg-surface px-2.5 text-[0.8125rem] font-normal shadow-xs outline-none transition-shadow focus:border-brand focus:ring-3 focus:ring-brand/20";
  const kind = () => {
    const current = column();
    if (current === "stages") return "stage";
    if (current === "workflowStep") return "step";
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
    if (kind() === "step")
      return (workflow()?.steps ?? []).map((step) => ({ value: step.id, label: step.name }));
    if (kind() === "stage")
      return workspace().environment.stages.map((stage) => ({
        value: stage.apiId,
        label: stage.displayName,
      }));
    if (kind() === "boolean")
      return [
        { value: "true", label: t("common.yes") },
        { value: "false", label: t("common.no") },
      ];
    if (kind() === "enum" && current && typeof current !== "string") {
      return enums(current).values.map((value) => ({
        value: value.apiId,
        label: value.displayName,
      }));
    }
    return [];
  };
  // Taxonomies: a term, or (`@<termId>`) the term and every term below it.
  const taxonomyField = () => {
    const current = column();
    return current && typeof current !== "string" && current.type === "taxonomy"
      ? current
      : undefined;
  };
  const within = () => text().startsWith(TERM_WITHIN_PREFIX);
  const termId = () => (within() ? text().slice(TERM_WITHIN_PREFIX.length) : text());
  return (
    <Switch>
      <Match when={taxonomyField()?.config?.taxonomyId}>
        {(taxonomyId) => (
          <div class="flex flex-col gap-2">
            <TermSelectField
              label={t("common.term")}
              placeholder={t("viewControls.chooseATerm")}
              taxonomyId={taxonomyId()}
              locale={workspace().environment.defaultLocale}
              value={termId() || null}
              onChange={(id) =>
                props.onChange(id ? `${within() ? TERM_WITHIN_PREFIX : ""}${id}` : null)
              }
            />
            <span class="flex items-center gap-2 text-[0.8125rem]">
              <Trans
                message="viewControls.includeTermsBelowIt2"
                values={{
                  checkboxControl: (
                    <CheckboxControl
                      label={t("viewControls.includeTermsBelowIt")}
                      checked={within()}
                      onCheckedChange={(checked) =>
                        props.onChange(
                          termId() ? `${checked ? TERM_WITHIN_PREFIX : ""}${termId()}` : null,
                        )
                      }
                    />
                  ),
                }}
              />
            </span>
          </div>
        )}
      </Match>
      <Match when={options().length > 0}>
        <SelectField
          label={t("common.value")}
          options={options()}
          value={text() || null}
          onValueChange={(value) => props.onChange(kind() === "boolean" ? value === "true" : value)}
        />
      </Match>
      <Match when>
        <label class="flex flex-col gap-1.5 text-[0.8125rem] font-medium">
          {t("common.value")}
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
      </Match>
    </Switch>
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
      <PopoverTrigger data-size="sm">
        <Icon name="plus" class="size-3.5 text-muted" />
        {t("viewControls.saveAsView")}
      </PopoverTrigger>
      <PopoverContent class="flex w-80 flex-col gap-3">
        <PopoverTitle class="text-[0.8125rem] font-semibold">
          {t("viewControls.saveAsView2")}
        </PopoverTitle>
        <TextField label={t("common.name")} value={name()} onValueChange={setName} />
        <TextField
          label={t("common.group")}
          description={
            props.groups.length > 0
              ? t("viewControls.optionalExisting", { groups: props.groups.join(", ") })
              : t("viewControls.optionalViewsInAGroupAre")
          }
          value={group()}
          onValueChange={setGroup}
        />
        <Show when={props.canShare}>
          <SwitchField
            label={t("viewControls.shareWithEveryone")}
            description={t("viewControls.otherwiseOnlyYouSeeIt")}
            checked={shared()}
            onCheckedChange={setShared}
          />
        </Show>
        <div class="flex justify-end gap-2 border-t border-line pt-3">
          <PopoverClose class="h-7 px-2.5 text-xs">{t("common.cancel")}</PopoverClose>
          <Button
            variant="solid"
            size="sm"
            onClick={() =>
              void props
                .onSave({ name: name(), group: group(), shared: shared() })
                .then((saved) => {
                  if (saved) setOpen(false);
                })
            }
          >
            {t("viewControls.saveView")}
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
      <MenuTrigger
        data-variant="ghost"
        data-size="sm"
        data-icon-only=""
        aria-label={t("viewControls.actionsForView", { name: props.view.name })}
        title={t("viewControls.viewActions")}
      >
        <Icon name="ellipsis" class="size-4" />
      </MenuTrigger>
      <MenuContent align="end">
        <MenuItem onSelect={props.onRename}>{t("viewControls.renameOrRegroup")}</MenuItem>
        <Show when={props.canShare}>
          <MenuItem onSelect={props.onToggleShared}>
            {props.view.shared
              ? t("viewControls.makePersonal")
              : t("viewControls.shareWithEveryone")}
          </MenuItem>
        </Show>
        <MenuSeparator />
        <MenuItem onSelect={props.onDelete}>{t("viewControls.deleteView")}</MenuItem>
      </MenuContent>
    </Menu>
  );
}
