import { Link, useNavigate } from "@tanstack/solid-router";
import { type EnumerationDef, type EnumerationValue, newId, toModelApiId } from "@tessera/core";
import { Badge, Button, Card, EmptyState, Icon, IconButton, TextField } from "@tessera/ui";
import { Input } from "@ui-sdk/solid/input";
import { Menu, MenuContent, MenuItem, MenuTrigger } from "@ui-sdk/solid/menu";
import { createSignal, For, Show } from "solid-js";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { createDragReorder } from "./dragReorder";
import { KIND_META } from "./labels";
import { IssueList, useSchemaEdit } from "./schemaEdit";
import { CopyValue, FormSection, SchemaDrawer } from "./schemaUi";

export function EnumerationDetail(props: { enumeration: EnumerationDef }) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const usedBy = () =>
    workspace().snapshot.models.flatMap((model) =>
      model.fields
        .filter((field) => field.config?.enumerationId === props.enumeration.id)
        .map((field) => ({ model, field })),
    );

  const remove = () => {
    const snapshot = workspace().snapshot;
    void edit(
      `Delete enumeration ${props.enumeration.apiId}`,
      {
        ...snapshot,
        enumerations: snapshot.enumerations.filter((e) => e.id !== props.enumeration.id),
      },
      `Deleted ${props.enumeration.displayName}`,
    );
  };

  return (
    <div class="flex flex-col gap-6">
      <header class="flex flex-wrap items-start justify-between gap-x-6 gap-y-4">
        <div class="flex min-w-0 items-start gap-3.5">
          <span class="mt-0.5 flex size-10 shrink-0 items-center justify-center rounded-xl border border-line bg-canvas text-muted shadow-xs">
            <Icon name="list" class="size-5" />
          </span>
          <div class="flex min-w-0 flex-col gap-1.5">
            <div class="flex flex-wrap items-center gap-2">
              <h1 class="truncate text-[1.375rem] leading-8 font-semibold tracking-tight">
                {props.enumeration.displayName}
              </h1>
              <Badge tone="warning">Enumeration</Badge>
            </div>
            <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
              <span class="flex items-center gap-1.5">
                API ID <CopyValue value={props.enumeration.apiId} label="API ID" />
              </span>
              <span>
                {props.enumeration.values.length}{" "}
                {props.enumeration.values.length === 1 ? "value" : "values"}
              </span>
            </div>
          </div>
        </div>
        <Show when={workspace().permissions.includes("schema:write")}>
          <div class="flex shrink-0 items-center gap-2">
            <Menu>
              <MenuTrigger aria-label="Enumeration actions" title="Enumeration actions">
                <Icon name="ellipsis" />
              </MenuTrigger>
              <MenuContent align="end" class="min-w-56">
                <MenuItem
                  destructive
                  disabled={usedBy().length > 0}
                  data-agent-confirm="Deletes this enumeration"
                  onSelect={remove}
                >
                  <Icon name="trash" />
                  <span class="flex flex-col">
                    Delete enumeration
                    <Show when={usedBy().length > 0}>
                      <span class="text-xs text-muted">Remove the fields that use it first</span>
                    </Show>
                  </span>
                </MenuItem>
              </MenuContent>
            </Menu>
            <EnumerationDrawer enumeration={props.enumeration} />
          </div>
        </Show>
      </header>
      <Card
        title="Values"
        description="Editors pick one of these. API IDs appear in the API."
        flush
      >
        <Show
          when={props.enumeration.values.length > 0}
          fallback={<EmptyState icon="list" title="No values yet" />}
        >
          <ul aria-label="Values" class="divide-y divide-line">
            <For each={props.enumeration.values}>
              {(value, index) => (
                <li class="flex items-center gap-3 px-5 py-2.5">
                  <span class="w-5 text-right text-xs text-muted tabular-nums">{index() + 1}</span>
                  <span class="min-w-0 flex-1 truncate text-sm font-medium">
                    {value.displayName}
                  </span>
                  <span class="truncate font-mono text-xs text-muted">{value.apiId}</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Card>
      <Card title="Used by" flush>
        <Show
          when={usedBy().length > 0}
          fallback={
            <p class="px-5 py-4 text-[0.8125rem] text-muted">No fields use this enumeration yet.</p>
          }
        >
          <ul aria-label="Fields using this enumeration" class="divide-y divide-line">
            <For each={usedBy()}>
              {(use) => (
                <li>
                  <Link
                    to="/projects/$slug/schema"
                    params={{ slug: workspace().project.slug }}
                    search={(prev) => ({
                      ...prev,
                      model: use.model.id,
                      enum: undefined,
                      view: undefined,
                    })}
                    class="flex items-center gap-3 px-5 py-2.5 text-sm transition-colors hover:bg-canvas/70"
                  >
                    <Icon name={KIND_META[use.model.kind].icon} class="size-4 text-muted" />
                    <span class="font-medium">{use.model.displayName}</span>
                    <span class="text-muted">›</span>
                    <span>{use.field.displayName}</span>
                    <span class="ml-auto font-mono text-xs text-muted">
                      {use.model.apiId}.{use.field.apiId}
                    </span>
                  </Link>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </Card>
    </div>
  );
}

interface EnumerationFormValues extends Record<string, unknown> {
  displayName: string;
  apiId: string;
  values: EnumerationValue[];
}

const emptyValue = (): EnumerationValue => ({ id: newId("val"), apiId: "", displayName: "" });

/**
 * Creates an enumeration, or edits `enumeration` when given. Removing a value is destructive.
 * `compact` makes the trigger the "+" of the Enumerations group.
 */
export function EnumerationDrawer(props: { enumeration?: EnumerationDef; compact?: boolean }) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const navigate = useNavigate({ from: "/projects/$slug/schema" });
  const [open, setOpen] = createSignal(false);
  const [issues, setIssues] = createSignal<string[]>([]);
  const [apiIdEdited, setApiIdEdited] = createSignal(false);

  const initialValues = (): EnumerationFormValues => ({
    displayName: props.enumeration?.displayName ?? "",
    apiId: props.enumeration?.apiId ?? "",
    values: props.enumeration?.values ?? [emptyValue()],
  });

  const form = createForm<EnumerationFormValues>({
    defaultValues: initialValues(),
    onSubmit: async (values) => {
      const enumeration: EnumerationDef = {
        id: props.enumeration?.id ?? newId("enm"),
        apiId: values.apiId,
        displayName: values.displayName.trim(),
        values: values.values
          .filter((value) => value.displayName.trim() || value.apiId)
          .map((value) => ({ ...value, displayName: value.displayName.trim() })),
      };
      const snapshot = workspace().snapshot;
      const enumerations = props.enumeration
        ? snapshot.enumerations.map((e) => (e.id === enumeration.id ? enumeration : e))
        : [...snapshot.enumerations, enumeration];
      const result = await edit(
        `${props.enumeration ? "Update" : "Create"} enumeration ${enumeration.apiId}`,
        { ...snapshot, enumerations },
        `${props.enumeration ? "Updated" : "Created"} ${enumeration.displayName}`,
      );
      if (result === null) return;
      setIssues(result);
      if (result.length > 0) return;
      setOpen(false);
      if (!props.enumeration) {
        await navigate({ search: (prev) => ({ ...prev, enum: enumeration.id, model: undefined }) });
      }
    },
  });

  const onOpenChange = (next: boolean) => {
    if (next) {
      form.reset(initialValues());
      setIssues([]);
      setApiIdEdited(props.enumeration !== undefined);
    }
    setOpen(next);
  };

  const setRow = (index: number, row: EnumerationValue) =>
    form.setValue(
      "values",
      form.values().values.map((value, i) => (i === index ? row : value)),
    );

  const drag = createDragReorder({
    ids: () => form.values().values.map((value) => value.id),
    onReorder: (ids) => {
      const byId = Object.fromEntries(form.values().values.map((value) => [value.id, value]));
      form.setValue(
        "values",
        ids.flatMap((id) => byId[id] ?? []),
      );
    },
  });

  return (
    <SchemaDrawer
      trigger={
        props.compact ? (
          <Icon name="plus" />
        ) : props.enumeration ? (
          "Edit enumeration"
        ) : (
          "Add enumeration"
        )
      }
      triggerLabel={props.compact ? "Add enumeration" : undefined}
      triggerVariant={props.compact ? "ghost" : "solid"}
      triggerSize={props.compact ? "sm" : undefined}
      triggerIconOnly={props.compact}
      title={props.enumeration ? `Edit ${props.enumeration.displayName}` : "Add enumeration"}
      description="A fixed set of values editors choose from."
      icon={
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
          <Icon name="list" class="size-[18px]" />
        </span>
      }
      open={open()}
      onOpenChange={onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel={props.enumeration ? "Save enumeration" : "Create enumeration"}
      submitting={form.isSubmitting()}
    >
      <FormSection
        title="Basics"
        description="The API ID is the enum type name in the GraphQL API."
      >
        <div class="grid grid-cols-2 gap-3">
          <TextField
            label="Display name"
            value={form.values().displayName}
            onValueChange={(value) => {
              form.setValue("displayName", value);
              if (!apiIdEdited()) form.setValue("apiId", toModelApiId(value));
            }}
          />
          <TextField
            label="API ID"
            value={form.values().apiId}
            onValueChange={(value) => {
              setApiIdEdited(true);
              form.setValue("apiId", value);
            }}
          />
        </div>
      </FormSection>
      <FormSection
        title="Values"
        description="Removing a value clears it from every entry that uses it."
      >
        <fieldset class="flex flex-col gap-2">
          <legend class="sr-only">Values</legend>
          <div
            aria-hidden="true"
            class="grid grid-cols-[2.25rem_1fr_1fr_1.75rem] gap-2 text-xs font-medium text-muted"
          >
            <span />
            <span>Display name</span>
            <span>API ID</span>
          </div>
          {/* Keyed by value id, so a row keeps its inputs (and focus) while its object is replaced. */}
          <For each={form.values().values} keyed={(value) => value.id}>
            {(value, index) => {
              let row: HTMLDivElement | undefined;
              return (
                <div
                  ref={(element) => {
                    row = element;
                  }}
                  class={`relative grid grid-cols-[2.25rem_1fr_1fr_1.75rem] items-center gap-2 rounded-md ${drag.rowClass(value().id)}`}
                  {...drag.row(value().id)}
                >
                  <span
                    aria-hidden="true"
                    title="Drag to reorder"
                    class="flex h-8 cursor-grab items-center justify-end gap-1 text-xs text-muted tabular-nums active:cursor-grabbing"
                    {...drag.handle(value().id, () => row)}
                  >
                    <Icon name="gripVertical" class="size-3.5 text-zinc-300 dark:text-zinc-600" />
                    {index() + 1}
                  </span>
                  <Input
                    aria-label={`Value ${index() + 1}`}
                    placeholder="Display name"
                    value={value().displayName}
                    onValueChange={(displayName) =>
                      setRow(index(), {
                        ...value(),
                        displayName,
                        // The API ID follows the name until it's edited by hand.
                        apiId:
                          value().apiId === toModelApiId(value().displayName)
                            ? toModelApiId(displayName)
                            : value().apiId,
                      })
                    }
                  />
                  <Input
                    aria-label={`Value ${index() + 1} API ID`}
                    placeholder="API ID"
                    class="font-mono"
                    value={value().apiId}
                    onValueChange={(apiId) => setRow(index(), { ...value(), apiId })}
                  />
                  <IconButton
                    icon="x"
                    label={`Remove value ${index() + 1}`}
                    variant="ghost"
                    size="sm"
                    onClick={() =>
                      form.setValue(
                        "values",
                        form.values().values.filter((_, i) => i !== index()),
                      )
                    }
                  />
                </div>
              );
            }}
          </For>
          <div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => form.setValue("values", [...form.values().values, emptyValue()])}
            >
              <Icon name="plus" class="size-3.5" />
              Add value
            </Button>
          </div>
        </fieldset>
      </FormSection>
      <IssueList issues={issues()} />
    </SchemaDrawer>
  );
}
