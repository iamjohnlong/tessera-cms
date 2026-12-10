import { useNavigate } from "@tanstack/solid-router";
import {
  type FieldDef,
  type FieldGroupDef,
  type ModelDef,
  type ModelKind,
  newId,
  pluralize,
  toModelApiId,
} from "@tessera/core";
import { Badge, Card, EmptyState, Icon, SelectField, SwitchField, TextField } from "@tessera/ui";
import { Menu, MenuContent, MenuItem, MenuSeparator, MenuTrigger } from "@ui-sdk/solid/menu";
import { createSignal, For, Show } from "solid-js";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { createDragReorder } from "./dragReorder";
import { FieldDrawer } from "./FieldDrawer";
import { GroupDrawer } from "./GroupDrawer";
import { GROUP_KIND_META, KIND_LABELS, KIND_META, TYPE_LABELS } from "./labels";
import { IssueList, useSchemaEdit } from "./schemaEdit";
import { CopyValue, FormSection, SchemaDrawer, TypeChip } from "./schemaUi";
import { PairBadge } from "./TwoWayReference";

/** A field setting, quieter than a badge: settings repeat on every row. */
const SETTING_CLASS =
  "inline-flex items-center rounded px-1.5 py-px text-[11px] leading-4 font-medium text-zinc-600 bg-zinc-100 dark:bg-white/6 dark:text-zinc-400";

/** The small up/down buttons next to a row's grip, shown on hover and focus. */
const MOVE_CLASS =
  "flex h-3.5 w-5 items-center justify-center rounded text-muted hover:bg-zinc-200/70 hover:text-ink disabled:pointer-events-none disabled:opacity-30 dark:hover:bg-white/10";

/** The row above the ungrouped fields in the field list; group header rows are `@` + id. */
const UNGROUPED = "@";

export function ModelDetail(props: { model: ModelDef }) {
  const workspace = useWorkspace();
  const canEdit = () => workspace().permissions.includes("schema:write");
  const edit = useSchemaEdit();
  const navigate = useNavigate({ from: "/projects/$slug/schema" });

  const withModel = (model: ModelDef) => {
    const snapshot = workspace().snapshot;
    return { ...snapshot, models: snapshot.models.map((m) => (m.id === model.id ? model : m)) };
  };

  const groups = () => props.model.groups ?? [];
  // The rows just saved (or being saved), shown until the schema catches up.
  const [pendingRows, setPendingRows] = createSignal<string[] | null>(null);
  /**
   * The list's rows in order: the ungrouped fields under `UNGROUPED`, then each group's header
   * (`@` + its id) and its fields. A field's group is the header above it.
   */
  const rows = () => {
    const pending = pendingRows();
    if (pending) return pending;
    const known = Object.fromEntries(groups().map((group) => [group.id, true]));
    const idsOf = (inGroup: (field: FieldDef) => boolean) =>
      props.model.fields.filter(inGroup).map((field) => field.id);
    return [
      UNGROUPED,
      ...idsOf((field) => !field.groupId || !known[field.groupId]),
      ...groups().flatMap((group) => [
        `@${group.id}`,
        ...idsOf((field) => field.groupId === group.id),
      ]),
    ];
  };
  const fieldsById = () => Object.fromEntries(props.model.fields.map((field) => [field.id, field]));

  /**
   * Saves the order and groups that `next` rows describe through the schema changeset path; the
   * list shows them right away.
   */
  const reorder = (next: string[]) => {
    const byId = fieldsById();
    let groupId: string | undefined;
    const fields: FieldDef[] = [];
    for (const row of next) {
      if (row.startsWith("@")) {
        groupId = row.slice(1) || undefined;
        continue;
      }
      const field = byId[row];
      if (!field) continue;
      const { groupId: _previous, ...rest } = field;
      fields.push(groupId ? { ...rest, groupId } : rest);
    }
    setPendingRows(next);
    void edit(
      `Reorder fields of ${props.model.apiId}`,
      withModel({ ...props.model, fields }),
      "Fields reordered",
    ).finally(() => setPendingRows(null));
  };

  /** Moves a row; past a group's header, a field joins that group (or the one above). */
  const move = (from: number, to: number) => {
    const next = [...rows()];
    const [id] = next.splice(from, 1);
    if (!id) return;
    next.splice(to, 0, id);
    reorder(next);
  };

  const drag = createDragReorder({ ids: rows, onReorder: reorder });

  const moveGroup = (from: number, to: number) => {
    const next = [...groups()];
    const [group] = next.splice(from, 1);
    if (!group) return;
    next.splice(to, 0, group);
    void edit(
      `Reorder groups of ${props.model.apiId}`,
      withModel({ ...props.model, groups: next }),
      "Groups reordered",
    );
  };

  /** Removes a group; its fields stay, ungrouped. Content is untouched. */
  const deleteGroup = (group: FieldGroupDef) => {
    const { groups: current = [], ...rest } = props.model;
    const remaining = current.filter((existing) => existing.id !== group.id);
    const model: ModelDef = {
      ...rest,
      fields: rest.fields.map((field) => {
        if (field.groupId !== group.id) return field;
        const { groupId: _removed, ...ungrouped } = field;
        return ungrouped;
      }),
      ...(remaining.length > 0 ? { groups: remaining } : {}),
    };
    void edit(
      `Delete group ${props.model.apiId}.${group.apiId}`,
      withModel(model),
      `Deleted ${group.displayName}`,
    );
  };

  const deleteField = (field: FieldDef) => {
    const { titleFieldId, ...rest } = props.model;
    const model: ModelDef = {
      ...rest,
      fields: rest.fields.filter((existing) => existing.id !== field.id),
      ...(titleFieldId && titleFieldId !== field.id ? { titleFieldId } : {}),
    };
    void edit(
      `Delete field ${props.model.apiId}.${field.apiId}`,
      withModel(model),
      `Deleted ${field.displayName}`,
    );
  };

  const deleteModel = () => {
    const snapshot = workspace().snapshot;
    void edit(
      `Delete model ${props.model.apiId}`,
      { ...snapshot, models: snapshot.models.filter((m) => m.id !== props.model.id) },
      `Deleted ${props.model.displayName}`,
    );
  };

  /** The rows as their fields and groups; the ungrouped rows' header stays `UNGROUPED`. */
  const rowItems = () => {
    const fields = fieldsById();
    const groupRows = Object.fromEntries(groups().map((group) => [`@${group.id}`, group]));
    return rows().map((id): FieldDef | FieldGroupDef | string => fields[id] ?? groupRows[id] ?? id);
  };

  /** Above the ungrouped fields, once the model has groups; dropping on it ungroups a field. */
  const ungroupedHeader = () => (
    <Show when={groups().length > 0}>
      <li
        class={`relative flex items-baseline gap-2 bg-canvas/60 px-3 py-1.5 text-xs ${drag.rowClass(UNGROUPED)}`}
        {...(canEdit() ? drag.row(UNGROUPED) : {})}
      >
        <span class="font-medium text-ink">Ungrouped</span>
        <span class="text-muted">
          {groups().some((group) => group.kind === "tab")
            ? "Shown in the Content tab, before the sections"
            : "Shown first, above the sections"}
        </span>
      </li>
    </Show>
  );

  /** A group's header row: its kind, names and actions; fields dropped on it join it. */
  const groupHeader = (group: FieldGroupDef) => {
    const position = () => groups().findIndex((candidate) => candidate.id === group.id);
    const count = () => props.model.fields.filter((field) => field.groupId === group.id).length;
    return (
      <li
        class={`group/row relative flex items-center gap-3 bg-canvas/60 py-2 pr-3 pl-3 ${drag.rowClass(`@${group.id}`)}`}
        {...(canEdit() ? drag.row(`@${group.id}`) : {})}
      >
        <span class="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-surface text-muted shadow-xs">
          <Icon name={GROUP_KIND_META[group.kind].icon} class="size-3.5" />
        </span>
        <div class="flex min-w-0 flex-1 flex-col">
          <div class="flex min-w-0 items-center gap-2">
            <span class="truncate text-[0.8125rem] font-semibold">{group.displayName}</span>
            <Badge tone={group.kind === "tab" ? "info" : "neutral"}>
              {GROUP_KIND_META[group.kind].label}
            </Badge>
            <Show when={group.collapsed}>
              <span class={SETTING_CLASS}>Collapsed</span>
            </Show>
          </div>
          <span class="truncate font-mono text-xs text-muted">{group.apiId}</span>
        </div>
        <span class="hidden shrink-0 text-xs text-muted sm:inline">
          {count() === 0
            ? canEdit()
              ? "Empty: drag fields here"
              : "No fields"
            : `${count()} ${count() === 1 ? "field" : "fields"}`}
        </span>
        <Show when={canEdit()}>
          <div class="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-focus-within/row:opacity-100 group-hover/row:opacity-100">
            <div class="flex flex-col items-center justify-center">
              <button
                type="button"
                class={MOVE_CLASS}
                aria-label={`Move group ${group.apiId} up`}
                title="Move group up"
                disabled={position() <= 0}
                onClick={() => moveGroup(position(), position() - 1)}
              >
                <Icon name="chevronDown" class="size-3 rotate-180" />
              </button>
              <button
                type="button"
                class={MOVE_CLASS}
                aria-label={`Move group ${group.apiId} down`}
                title="Move group down"
                disabled={position() === groups().length - 1}
                onClick={() => moveGroup(position(), position() + 1)}
              >
                <Icon name="chevronDown" class="size-3" />
              </button>
            </div>
            <GroupDrawer model={props.model} group={group} />
            <button
              type="button"
              aria-label={`Delete group ${group.apiId}`}
              title="Delete group (its fields stay, ungrouped)"
              class="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
              onClick={() => deleteGroup(group)}
            >
              <Icon name="trash" class="size-3.5" />
            </button>
          </div>
        </Show>
      </li>
    );
  };

  return (
    <div class="flex flex-col gap-6">
      <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div class="flex min-w-0 items-start gap-3.5">
          <span class="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas text-muted shadow-xs">
            <Icon name={KIND_META[props.model.kind].icon} class="size-5" />
          </span>
          <div class="flex min-w-0 flex-col gap-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="truncate text-[1.375rem] leading-8 font-semibold tracking-tight">
                {props.model.displayName}
              </h1>
              <Badge tone={props.model.kind === "model" ? "neutral" : "info"}>
                {KIND_LABELS[props.model.kind]}
              </Badge>
              <Show when={props.model.hierarchical}>
                <Badge tone="info">Hierarchical</Badge>
              </Show>
              <Show when={props.model.variants}>
                <Badge tone="info">Variants</Badge>
              </Show>
            </div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span class="flex items-center gap-1.5">
                API ID <CopyValue value={props.model.apiId} label="API ID" />
              </span>
              <span class="flex items-center gap-1.5">
                Plural <CopyValue value={props.model.pluralApiId} label="plural API ID" />
              </span>
              <span>
                {props.model.fields.length} {props.model.fields.length === 1 ? "field" : "fields"}
              </span>
            </div>
            <Show when={props.model.description}>
              <p class="max-w-2xl text-sm text-muted">{props.model.description}</p>
            </Show>
          </div>
        </div>
        <Show when={canEdit()}>
          <div class="flex shrink-0 items-center gap-2">
            <Menu>
              <MenuTrigger aria-label="Model actions" title="Model actions">
                <Icon name="ellipsis" />
              </MenuTrigger>
              <MenuContent align="end" class="min-w-48">
                <Show when={props.model.kind !== "component"}>
                  <MenuItem
                    onSelect={() =>
                      void navigate({
                        to: "/projects/$slug/content/$modelApiId",
                        params: { slug: workspace().project.slug, modelApiId: props.model.apiId },
                        search: { env: workspace().environment.apiId },
                      })
                    }
                  >
                    <Icon name="arrowRight" />
                    View entries
                  </MenuItem>
                  <MenuSeparator />
                </Show>
                <MenuItem
                  destructive
                  data-agent-confirm="Deletes this model and all its entries"
                  onSelect={deleteModel}
                >
                  <Icon name="trash" />
                  Delete model
                </MenuItem>
              </MenuContent>
            </Menu>
            <ModelDrawer model={props.model} />
            <FieldDrawer model={props.model} />
          </div>
        </Show>
      </header>
      <Card
        title="Fields"
        description={
          canEdit()
            ? groups().length > 0
              ? "The order here is the order editors see. Drag a field into a group to move it."
              : "The order here is the order editors see. Click a field to edit it."
            : "The order here is the order editors see."
        }
        actions={canEdit() ? <GroupDrawer model={props.model} /> : undefined}
        flush
        id="model-fields"
      >
        <Show
          when={props.model.fields.length > 0 || groups().length > 0}
          fallback={
            <EmptyState
              icon="type"
              title="No fields yet"
              description={`Fields define what editors fill in for each ${props.model.displayName}.`}
              action={
                canEdit() ? (
                  <FieldDrawer model={props.model} trigger="Add your first field" />
                ) : undefined
              }
            />
          }
        >
          {/* Rows follow the list's own width: the type and settings move under the name when
              their columns don't fit, and the actions stay shown until there's room to hover. */}
          <ul aria-label="Fields" class="@container/fields divide-y divide-line">
            <For each={rowItems()}>
              {(item, index) => {
                if (typeof item === "string") return ungroupedHeader();
                if (!("type" in item)) return groupHeader(item);
                const field = item;
                let editTrigger: HTMLButtonElement | undefined;
                let row: HTMLLIElement | undefined;
                return (
                  // biome-ignore lint/a11y/useKeyWithClickEvents: a pointer shortcut to the row's edit button, which is the keyboard path
                  <li
                    ref={(element) => {
                      row = element;
                    }}
                    class={`group/row relative flex items-center gap-3 py-2.5 pr-3 pl-1.5 transition-colors hover:bg-canvas/70 ${canEdit() ? "cursor-pointer" : ""} ${drag.rowClass(field.id)}`}
                    onClick={(event) => {
                      if (!(event.target instanceof Element)) return;
                      // Popups render in place, so clicks inside the field's drawer (its labels,
                      // a select's options) bubble up here too; only the row's own area opens it.
                      if (
                        event.target.closest(
                          "button, a, [role=menuitem], [data-drag-handle], [role=dialog], [role=listbox]",
                        )
                      )
                        return;
                      editTrigger?.click();
                    }}
                    {...(canEdit() ? drag.row(field.id) : {})}
                  >
                    <div class="flex h-8 shrink-0 items-center gap-0.5">
                      <span
                        aria-hidden="true"
                        data-drag-handle
                        title={canEdit() ? "Drag to reorder" : undefined}
                        class={`flex h-8 w-4 items-center justify-center rounded text-zinc-300 dark:text-zinc-600 ${canEdit() ? "cursor-grab group-hover/row:text-zinc-500 active:cursor-grabbing dark:group-hover/row:text-zinc-400" : ""}`}
                        {...(canEdit() ? drag.handle(field.id, () => row) : {})}
                      >
                        <Icon name="gripVertical" class="size-3.5" />
                      </span>
                      <Show when={canEdit()}>
                        <div class="flex flex-col items-center justify-center opacity-0 group-focus-within/row:opacity-100 group-hover/row:opacity-100">
                          <button
                            type="button"
                            class={MOVE_CLASS}
                            aria-label={`Move ${field.apiId} up`}
                            title="Move up"
                            disabled={index() <= 1}
                            onClick={() => move(index(), index() - 1)}
                          >
                            <Icon name="chevronDown" class="size-3 rotate-180" />
                          </button>
                          <button
                            type="button"
                            class={MOVE_CLASS}
                            aria-label={`Move ${field.apiId} down`}
                            title="Move down"
                            disabled={index() === rows().length - 1}
                            onClick={() => move(index(), index() + 1)}
                          >
                            <Icon name="chevronDown" class="size-3" />
                          </button>
                        </div>
                      </Show>
                    </div>
                    <TypeChip type={field.type} />
                    <div class="flex min-w-0 flex-[2] flex-col">
                      <div class="flex min-w-0 items-center gap-2">
                        <span class="truncate text-sm font-medium" title={field.displayName}>
                          {field.displayName}
                        </span>
                        <Show when={props.model.titleFieldId === field.id}>
                          <Badge tone="info">Title</Badge>
                        </Show>
                        {/* Deprecation (FS-08): the field still works, its API marks it. */}
                        <Show when={field.deprecated}>
                          <span title={field.deprecationReason ?? "Deprecated"}>
                            <Badge tone="warning">
                              <Icon name="triangleAlert" class="size-3" />
                              Deprecated
                            </Badge>
                          </span>
                        </Show>
                      </div>
                      <span class="truncate font-mono text-xs text-muted" title={field.apiId}>
                        {field.apiId}
                      </span>
                      <div class="mt-1 flex flex-wrap items-center gap-1 text-xs text-muted @3xl/fields:hidden">
                        <span class="mr-0.5 @xl/fields:hidden">{TYPE_LABELS[field.type]}</span>
                        <Show when={field.list}>
                          <span class={`${SETTING_CLASS} @xl/fields:hidden`}>List</span>
                        </Show>
                        <FieldSettings field={field} />
                      </div>
                    </div>
                    <div class="hidden w-36 shrink-0 items-center gap-1.5 text-[0.8125rem] text-muted @xl/fields:flex">
                      <span class="truncate">{TYPE_LABELS[field.type]}</span>
                      <Show when={field.list}>
                        <span class={SETTING_CLASS} title="Holds several values">
                          List
                        </span>
                      </Show>
                    </div>
                    <div class="hidden min-w-0 flex-[3] flex-wrap justify-end gap-1 @3xl/fields:flex">
                      <FieldSettings field={field} />
                    </div>
                    <Show when={canEdit()}>
                      <div class="flex shrink-0 items-center gap-0.5 transition-opacity @3xl/fields:opacity-0 @3xl/fields:group-focus-within/row:opacity-100 @3xl/fields:group-hover/row:opacity-100">
                        <FieldDrawer
                          model={props.model}
                          field={field}
                          triggerRef={(element) => {
                            editTrigger = element;
                          }}
                        />
                        <button
                          type="button"
                          aria-label={`Delete field ${field.apiId}`}
                          title="Delete field"
                          class="flex size-7 items-center justify-center rounded-md text-muted transition-colors hover:bg-red-50 hover:text-red-600 dark:hover:bg-red-500/10 dark:hover:text-red-400"
                          onClick={() => deleteField(field)}
                        >
                          <Icon name="trash" class="size-3.5" />
                        </button>
                      </div>
                    </Show>
                  </li>
                );
              }}
            </For>
          </ul>
        </Show>
      </Card>
    </div>
  );
}

/** The field's settings as chips: required, unique, localized and so on. */
function FieldSettings(props: { field: FieldDef }) {
  return (
    <>
      {/* Two-way references: the other side of the field's pair. */}
      <PairBadge field={props.field} class={SETTING_CLASS} />
      <Show when={props.field.required}>
        <span class={SETTING_CLASS}>Required</span>
      </Show>
      <Show when={props.field.unique}>
        <span class={SETTING_CLASS}>Unique</span>
      </Show>
      <Show when={props.field.localized}>
        <span class={SETTING_CLASS}>Localized</span>
      </Show>
      <Show when={props.field.filterable}>
        <span class={SETTING_CLASS}>Filterable</span>
      </Show>
      <Show when={props.field.searchable}>
        <span class={SETTING_CLASS}>Searchable</span>
      </Show>
      <Show when={props.field.variant}>
        <span class={SETTING_CLASS} title="Variants can give it their own value">
          Variant
        </span>
      </Show>
      <Show when={props.field.config?.slugTemplate}>
        <span class={SETTING_CLASS}>Template</span>
      </Show>
      <Show when={props.field.config?.jsonSchema}>
        <span class={SETTING_CLASS}>JSON Schema</span>
      </Show>
      <Show when={props.field.config?.codeLanguage}>
        {(language) => <span class={SETTING_CLASS}>{language()}</span>}
      </Show>
      <Show when={props.field.config?.assetRules}>
        <span class={SETTING_CLASS}>Asset rules</span>
      </Show>
    </>
  );
}

interface ModelFormValues extends Record<string, unknown> {
  displayName: string;
  apiId: string;
  pluralApiId: string;
  description: string;
  kind: ModelKind;
  titleFieldId: string | null;
  /** Hierarchies (MOD-16): entries nest under a parent entry of the same model. */
  hierarchical: boolean;
  /** Variants (PERS-01): entries can have variants for segments. */
  variants: boolean;
}

/**
 * Creates a model, or edits `model` when given. A model's kind can't change. With `kind` the
 * trigger is the "+" of that kind's group in the schema list, and the kind starts chosen.
 */
export function ModelDrawer(props: { model?: ModelDef; kind?: ModelKind; trigger?: string }) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const navigate = useNavigate({ from: "/projects/$slug/schema" });
  const [open, setOpen] = createSignal(false);
  const [issues, setIssues] = createSignal<string[]>([]);
  const [apiIdEdited, setApiIdEdited] = createSignal(false);
  const [pluralEdited, setPluralEdited] = createSignal(false);

  const initialValues = (): ModelFormValues => ({
    displayName: props.model?.displayName ?? "",
    apiId: props.model?.apiId ?? "",
    pluralApiId: props.model?.pluralApiId ?? "",
    description: props.model?.description ?? "",
    kind: props.model?.kind ?? props.kind ?? "model",
    titleFieldId: props.model?.titleFieldId ?? null,
    hierarchical: props.model?.hierarchical ?? false,
    variants: props.model?.variants ?? false,
  });

  const form = createForm<ModelFormValues>({
    defaultValues: initialValues(),
    onSubmit: async (values) => {
      const description = values.description.trim();
      const model: ModelDef = {
        id: props.model?.id ?? newId("mdl"),
        apiId: values.apiId,
        pluralApiId: values.pluralApiId,
        displayName: values.displayName.trim(),
        kind: values.kind,
        // Variants off: fields stop varying too (docs/VARIANTS.md).
        fields: (props.model?.fields ?? []).map((field) => {
          if (values.variants || !field.variant) return field;
          const { variant: _variant, ...rest } = field;
          return rest;
        }),
        ...(props.model?.groups ? { groups: props.model.groups } : {}),
        ...(description ? { description } : {}),
        ...(values.titleFieldId ? { titleFieldId: values.titleFieldId } : {}),
        ...(values.kind === "model" && values.hierarchical ? { hierarchical: true } : {}),
        ...(values.kind !== "component" && values.variants ? { variants: true } : {}),
      };
      const snapshot = workspace().snapshot;
      const models = props.model
        ? snapshot.models.map((m) => (m.id === model.id ? model : m))
        : [...snapshot.models, model];
      const result = await edit(
        `${props.model ? "Update" : "Create"} model ${model.apiId}`,
        { ...snapshot, models },
        `${props.model ? "Updated" : "Created"} ${model.displayName}`,
      );
      if (result === null) return;
      setIssues(result);
      if (result.length > 0) return;
      setOpen(false);
      if (!props.model) {
        await navigate({ search: (prev) => ({ ...prev, model: model.id, enum: undefined }) });
      }
    },
  });

  const onOpenChange = (next: boolean) => {
    if (next) {
      form.reset(initialValues());
      setIssues([]);
      setApiIdEdited(props.model !== undefined);
      setPluralEdited(props.model !== undefined);
    }
    setOpen(next);
  };

  const kind = () => form.values().kind;

  return (
    <SchemaDrawer
      trigger={
        props.kind ? (
          <Icon name="plus" />
        ) : (
          (props.trigger ?? (props.model ? "Edit model" : "Add model"))
        )
      }
      triggerLabel={props.kind ? `Add ${KIND_LABELS[props.kind].toLowerCase()}` : undefined}
      triggerVariant={props.kind ? "ghost" : props.model ? "outline" : "solid"}
      triggerSize={props.kind ? "sm" : undefined}
      triggerIconOnly={props.kind !== undefined}
      title={
        props.model ? `Edit ${props.model.displayName}` : `Add ${KIND_LABELS[kind()].toLowerCase()}`
      }
      description={
        props.model
          ? "Rename it or change how its entries are named."
          : KIND_META[kind()].description
      }
      icon={
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
          <Icon name={KIND_META[kind()].icon} class="size-[18px]" />
        </span>
      }
      open={open()}
      onOpenChange={onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel={props.model ? "Save model" : `Create ${KIND_LABELS[kind()].toLowerCase()}`}
      submitting={form.isSubmitting()}
    >
      <Show when={!props.model}>
        <FormSection title="Kind">
          <fieldset class="grid grid-cols-3 gap-2">
            <legend class="sr-only">Kind</legend>
            <For each={["model", "component", "singleton"] as const}>
              {(value) => (
                <label class="flex cursor-pointer flex-col items-start gap-2 rounded-lg border border-line bg-surface p-3 shadow-xs transition-colors hover:border-zinc-300 has-checked:border-brand has-checked:bg-brand-soft has-checked:ring-1 has-checked:ring-brand has-focus-visible:outline-2 has-focus-visible:outline-brand dark:hover:border-zinc-700">
                  <input
                    type="radio"
                    name="kind"
                    value={value}
                    class="sr-only"
                    checked={kind() === value}
                    onChange={() => form.setValue("kind", value)}
                  />
                  <Icon
                    name={KIND_META[value].icon}
                    class={`size-4 ${kind() === value ? "text-brand" : "text-muted"}`}
                  />
                  <span class="text-[0.8125rem] font-medium">{KIND_LABELS[value]}</span>
                </label>
              )}
            </For>
          </fieldset>
        </FormSection>
      </Show>
      <FormSection title="Basics">
        <TextField
          label="Display name"
          value={form.values().displayName}
          onValueChange={(value) => {
            form.setValue("displayName", value);
            const apiId = toModelApiId(value);
            if (!apiIdEdited()) form.setValue("apiId", apiId);
            if (!pluralEdited()) form.setValue("pluralApiId", apiId ? pluralize(apiId) : "");
          }}
        />
        <TextField
          label="Description"
          value={form.values().description}
          onValueChange={(value) => form.setValue("description", value)}
        />
      </FormSection>
      <FormSection title="API" description="How this model is named in the GraphQL and REST APIs.">
        <div class="grid grid-cols-2 gap-3">
          <TextField
            label="API ID"
            value={form.values().apiId}
            onValueChange={(value) => {
              setApiIdEdited(true);
              form.setValue("apiId", value);
              if (!pluralEdited()) form.setValue("pluralApiId", value ? pluralize(value) : "");
            }}
          />
          <TextField
            label="Plural API ID"
            value={form.values().pluralApiId}
            onValueChange={(value) => {
              setPluralEdited(true);
              form.setValue("pluralApiId", value);
            }}
          />
        </div>
      </FormSection>
      <Show when={props.model}>
        {(model) => (
          <FormSection title="Entries">
            <SelectField
              label="Title field"
              description="Names entries in lists and pickers."
              placeholder="None"
              options={model()
                .fields.filter((field) => field.type === "string" && !field.list)
                .map((field) => ({ value: field.id, label: field.displayName }))}
              value={form.values().titleFieldId}
              onValueChange={(value) => form.setValue("titleFieldId", value)}
            />
            <p class="text-xs text-muted">
              Kind: {KIND_LABELS[model().kind]}. A model's kind can't change after it's created.
            </p>
          </FormSection>
        )}
      </Show>
      <Show when={kind() === "model"}>
        <FormSection
          title="Hierarchy"
          description="For pages and folders: each entry can sit under a parent entry, with breadcrumbs and a full path in the API."
        >
          <div class="rounded-lg border border-line px-3.5 py-3">
            <SwitchField
              label="Hierarchical"
              description="Entries get a parent, an order among their siblings, and a path from their slugs."
              checked={form.values().hierarchical}
              onCheckedChange={(checked) => form.setValue("hierarchical", checked)}
            />
          </div>
          <Show when={props.model?.hierarchical && !form.values().hierarchical}>
            <p
              role="alert"
              class="m-0 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
            >
              <Icon name="triangleAlert" class="mt-px size-3.5 shrink-0" />
              Turning the hierarchy off moves every entry back to the top level. Their parents and
              order are lost; you'll be asked to confirm.
            </p>
          </Show>
        </FormSection>
      </Show>
      <Show when={kind() !== "component"}>
        <FormSection
          title="Variants"
          description="Personalization: an entry can have variants for segments like VIP customers, each with its own values for the fields you mark as variant fields."
        >
          <div class="rounded-lg border border-line px-3.5 py-3">
            <SwitchField
              label="Variants"
              description="Entries get variants, drafted and published on their own. Mark fields as variant fields in their settings."
              checked={form.values().variants}
              onCheckedChange={(checked) => form.setValue("variants", checked)}
            />
          </div>
          <Show when={props.model?.variants && !form.values().variants}>
            <p
              role="alert"
              class="m-0 flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200"
            >
              <Icon name="triangleAlert" class="mt-px size-3.5 shrink-0" />
              Turning variants off deletes every entry's variants, published ones too; you'll be
              asked to confirm.
            </p>
          </Show>
        </FormSection>
      </Show>
      <IssueList issues={issues()} />
    </SchemaDrawer>
  );
}
