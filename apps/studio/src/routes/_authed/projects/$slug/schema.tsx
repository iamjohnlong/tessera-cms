import type { JSX } from "@solidjs/web";
import { createFileRoute, Link } from "@tanstack/solid-router";
import {
  FIELD_TYPES,
  type FieldDef,
  type FieldType,
  INDEXABLE_TYPES,
  type ModelDef,
  type ModelKind,
  NON_LOCALIZABLE_TYPES,
  newId,
  type SchemaOp,
  SEARCHABLE_TYPES,
  UNIQUE_CAPABLE_TYPES,
  type Validations,
} from "@tessera/core";
import {
  Badge,
  Button,
  MultiSelectField,
  NumberField,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  DialogTrigger,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { z } from "zod";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { pluralize, toFieldApiId, toModelApiId } from "~/lib/naming";
import { schemaIssueMessages, useSchemaChange } from "~/lib/schemaChange";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({ model: z.string().optional() });

export const Route = createFileRoute("/_authed/projects/$slug/schema")({
  ssr: false,
  validateSearch: searchSchema,
  component: SchemaPage,
});

const KIND_LABELS: Record<ModelKind, string> = {
  model: "Model",
  singleton: "Singleton",
  component: "Component",
};

const TYPE_LABELS: Record<FieldType, string> = {
  string: "Single-line text",
  text: "Multi-line text",
  markdown: "Markdown",
  slug: "Slug",
  richText: "Rich text",
  int: "Integer",
  float: "Float",
  boolean: "Boolean",
  date: "Date",
  datetime: "Date & time",
  json: "JSON",
  color: "Color",
  location: "Location",
  enum: "Enumeration",
  reference: "Reference",
  component: "Component",
  email: "Email",
  url: "URL",
};

/** Runs a schema change and reports the outcome; returns the INVALID_SCHEMA issues, if any. */
async function runChange(change: () => Promise<unknown>, success: string): Promise<string[]> {
  try {
    await change();
    toast(success);
    return [];
  } catch (error) {
    const appError = toAppError(error);
    const issues = appError.code === "INVALID_SCHEMA" ? schemaIssueMessages(appError.details) : [];
    if (issues.length === 0) toast("The schema change failed", { description: appError.message });
    return issues.length > 0 ? issues : [appError.message];
  }
}

function SchemaPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const models = () => workspace().snapshot.models;
  const selected = () => models().find((model) => model.id === search().model) ?? models()[0];

  return (
    <div class="flex min-h-full">
      <div class="flex w-64 shrink-0 flex-col gap-4 border-r border-line p-4">
        <div class="flex items-center justify-between">
          <h2 class="text-sm font-semibold">Models</h2>
          <AddModelDialog />
        </div>
        <ul class="flex flex-col gap-1" aria-label="Models">
          <For each={models()} fallback={<li class="text-xs text-muted">No models yet.</li>}>
            {(model) => (
              <li>
                <Link
                  to="/projects/$slug/schema"
                  params={{ slug: params().slug }}
                  search={(prev) => ({ ...prev, model: model.id })}
                  class="flex items-center justify-between rounded px-2 py-1 text-sm hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-current={selected()?.id === model.id ? "page" : undefined}
                >
                  <span>{model.displayName}</span>
                  <Badge>{KIND_LABELS[model.kind]}</Badge>
                </Link>
              </li>
            )}
          </For>
        </ul>
        <Show when={workspace().snapshot.enumerations.length > 0}>
          <h2 class="text-sm font-semibold">Enumerations</h2>
          <ul class="flex flex-col gap-1 text-sm" aria-label="Enumerations">
            <For each={workspace().snapshot.enumerations}>
              {(enumeration) => (
                <li class="px-2 py-1">
                  {enumeration.displayName}{" "}
                  <span class="text-xs text-muted">({enumeration.values.length} values)</span>
                </li>
              )}
            </For>
          </ul>
        </Show>
      </div>
      <div class="min-w-0 flex-1 p-6">
        <Show
          when={selected()}
          fallback={<p class="text-sm text-muted">Add a model to start shaping your content.</p>}
        >
          {(model) => <ModelDetail model={model()} />}
        </Show>
      </div>
    </div>
  );
}

function ModelDetail(props: { model: ModelDef }) {
  const workspace = useWorkspace();
  const changeSchema = useSchemaChange();
  const confirmDelete = createConfirm<{ field: FieldDef }>();

  const deleteField = async (field: FieldDef) => {
    if (!(await confirmDelete({ field }))) return;
    await runChange(
      () =>
        changeSchema(
          workspace().environment._id,
          `Delete field ${props.model.apiId}.${field.apiId}`,
          [{ op: "deleteField", modelId: props.model.id, fieldId: field.id }],
          { confirmDestructive: true },
        ),
      `Deleted ${field.displayName}`,
    );
  };

  return (
    <div class="flex flex-col gap-4">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h1 class="text-xl font-semibold">{props.model.displayName}</h1>
          <p class="font-mono text-xs text-muted">
            {props.model.apiId} · {props.model.pluralApiId}
          </p>
        </div>
        <AddFieldDialog model={props.model} />
      </div>
      <table class="w-full border-collapse text-sm">
        <thead class="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
          <tr>
            <th class="px-3 py-2 font-medium">API ID</th>
            <th class="px-3 py-2 font-medium">Type</th>
            <th class="px-3 py-2 font-medium">Settings</th>
            <th class="px-3 py-2 font-medium">
              <span class="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <For
            each={props.model.fields}
            fallback={
              <tr>
                <td colspan={4} class="px-3 py-6 text-center text-muted">
                  No fields yet.
                </td>
              </tr>
            }
          >
            {(field) => (
              <tr class="border-b border-line">
                <td class="px-3 py-2">
                  <span class="font-mono">{field.apiId}</span>
                  <Show when={props.model.titleFieldId === field.id}>
                    {" "}
                    <Badge tone="info">title</Badge>
                  </Show>
                </td>
                <td class="px-3 py-2">
                  {TYPE_LABELS[field.type]}
                  {field.list ? " (list)" : ""}
                </td>
                <td class="flex flex-wrap gap-1 px-3 py-2">
                  <Show when={field.required}>
                    <Badge>required</Badge>
                  </Show>
                  <Show when={field.unique}>
                    <Badge tone="warning">unique</Badge>
                  </Show>
                  <Show when={field.localized}>
                    <Badge>localized</Badge>
                  </Show>
                  <Show when={field.filterable}>
                    <Badge>filterable</Badge>
                  </Show>
                  <Show when={field.searchable}>
                    <Badge>searchable</Badge>
                  </Show>
                </td>
                <td class="px-3 py-2 text-right">
                  <Button
                    variant="outline"
                    aria-label={`Delete field ${field.apiId}`}
                    onClick={() => void deleteField(field)}
                  >
                    Delete
                  </Button>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <AlertDialog controller={confirmDelete.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ field: FieldDef }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete {state.payload?.field.displayName}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                The field and its values in every entry, stage and locale are removed. This can't be
                undone.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Delete field
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

function IssueList(props: { issues: string[] }) {
  return (
    <Show when={props.issues.length > 0}>
      <ul role="alert" class="list-disc rounded-md bg-red-50 py-2 pr-3 pl-6 text-xs text-red-700">
        <For each={props.issues}>{(issue) => <li>{issue}</li>}</For>
      </ul>
    </Show>
  );
}

function SchemaDialog(props: {
  trigger: string;
  title: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: () => void;
  submitLabel: string;
  submitting: boolean;
  children: JSX.Element;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogTrigger data-variant="solid">{props.trigger}</DialogTrigger>
      <DialogBackdrop />
      <DialogContent class="max-h-[90vh] w-full max-w-lg overflow-y-auto">
        <form
          class="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            props.onSubmit();
          }}
        >
          <DialogTitle class="text-lg font-semibold">{props.title}</DialogTitle>
          {props.children}
          <div class="flex justify-end gap-2">
            <DialogClose>Cancel</DialogClose>
            <Button type="submit" variant="solid" disabled={props.submitting}>
              {props.submitLabel}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function AddModelDialog() {
  const workspace = useWorkspace();
  const changeSchema = useSchemaChange();
  const navigate = Route.useNavigate();
  const [open, setOpen] = createSignal(false);
  const [issues, setIssues] = createSignal<string[]>([]);
  const [apiIdEdited, setApiIdEdited] = createSignal(false);
  const [pluralEdited, setPluralEdited] = createSignal(false);

  const form = createForm({
    defaultValues: { displayName: "", apiId: "", pluralApiId: "", kind: "model" as ModelKind },
    onSubmit: async (values) => {
      const model: ModelDef = {
        id: newId("mdl"),
        ...values,
        displayName: values.displayName.trim(),
        fields: [],
      };
      const result = await runChange(
        () =>
          changeSchema(workspace().environment._id, `Create model ${model.apiId}`, [
            { op: "createModel", model },
          ]),
        `Created ${model.displayName}`,
      );
      setIssues(result);
      if (result.length > 0) return;
      setOpen(false);
      form.reset();
      setApiIdEdited(false);
      setPluralEdited(false);
      await navigate({ search: (prev) => ({ ...prev, model: model.id }) });
    },
  });

  return (
    <SchemaDialog
      trigger="Add model"
      title="Add model"
      open={open()}
      onOpenChange={setOpen}
      onSubmit={() => void form.submit()}
      submitLabel="Create model"
      submitting={form.isSubmitting()}
    >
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
        label="API ID"
        description="The type name in the GraphQL API."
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
      <SelectField
        label="Kind"
        options={Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))}
        value={form.values().kind}
        onValueChange={(value) => form.setValue("kind", (value ?? "model") as ModelKind)}
      />
      <IssueList issues={issues()} />
    </SchemaDialog>
  );
}

interface FieldFormValues extends Record<string, unknown> {
  type: FieldType;
  displayName: string;
  apiId: string;
  required: boolean;
  unique: boolean;
  localized: boolean;
  filterable: boolean;
  searchable: boolean;
  list: boolean;
  isTitle: boolean;
  allowedModelIds: string[];
  allowedComponentIds: string[];
  enumerationId: string | null;
  slugSourceFieldId: string | null;
  minLength: number | null;
  maxLength: number | null;
  min: number | null;
  max: number | null;
  pattern: string;
}

const STRING_LIKE: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  email: true,
  url: true,
};

function fieldFromForm(values: FieldFormValues): FieldDef {
  const validations: Validations = {};
  if (values.minLength !== null) validations.minLength = values.minLength;
  if (values.maxLength !== null) validations.maxLength = values.maxLength;
  if (values.min !== null) validations.min = values.min;
  if (values.max !== null) validations.max = values.max;
  if (values.pattern.trim()) validations.pattern = { regex: values.pattern.trim() };
  const config: NonNullable<FieldDef["config"]> = {};
  if (values.type === "reference") config.allowedModelIds = values.allowedModelIds;
  if (values.type === "component") config.allowedComponentIds = values.allowedComponentIds;
  if (values.type === "enum" && values.enumerationId) config.enumerationId = values.enumerationId;
  if (values.type === "slug" && values.slugSourceFieldId) {
    config.slugSourceFieldId = values.slugSourceFieldId;
  }
  return {
    id: newId("fld"),
    apiId: values.apiId,
    displayName: values.displayName.trim(),
    type: values.type,
    list: values.list,
    required: values.required,
    unique: values.unique,
    localized: values.localized,
    visibility: "readWrite",
    filterable: values.filterable || values.unique,
    searchable: values.searchable,
    ...(Object.keys(validations).length > 0 ? { validations } : {}),
    ...(Object.keys(config).length > 0 ? { config } : {}),
  };
}

const EMPTY_FIELD_FORM: FieldFormValues = {
  type: "string",
  displayName: "",
  apiId: "",
  required: false,
  unique: false,
  localized: false,
  filterable: false,
  searchable: false,
  list: false,
  isTitle: false,
  allowedModelIds: [],
  allowedComponentIds: [],
  enumerationId: null,
  slugSourceFieldId: null,
  minLength: null,
  maxLength: null,
  min: null,
  max: null,
  pattern: "",
};

function AddFieldDialog(props: { model: ModelDef }) {
  const workspace = useWorkspace();
  const changeSchema = useSchemaChange();
  const [open, setOpen] = createSignal(false);
  const [issues, setIssues] = createSignal<string[]>([]);
  const [apiIdEdited, setApiIdEdited] = createSignal(false);

  const form = createForm<FieldFormValues>({
    defaultValues: EMPTY_FIELD_FORM,
    onSubmit: async (values) => {
      const field = fieldFromForm(values);
      const ops: SchemaOp[] = [{ op: "addField", modelId: props.model.id, field }];
      if (values.isTitle) {
        ops.push({ op: "updateModel", modelId: props.model.id, patch: { titleFieldId: field.id } });
      }
      const result = await runChange(
        () =>
          changeSchema(
            workspace().environment._id,
            `Add field ${props.model.apiId}.${field.apiId}`,
            ops,
          ),
        `Added ${field.displayName}`,
      );
      setIssues(result);
      if (result.length > 0) return;
      setOpen(false);
      form.reset(EMPTY_FIELD_FORM);
      setApiIdEdited(false);
    },
  });

  const type = () => form.values().type;
  const models = () => workspace().snapshot.models;
  const optionsOf = (kind: (m: ModelDef) => boolean) =>
    models()
      .filter(kind)
      .map((m) => ({ value: m.id, label: m.displayName }));
  const flag = (
    name: "required" | "unique" | "localized" | "filterable" | "searchable" | "list" | "isTitle",
    label: string,
    description?: string,
  ) => (
    <SwitchField
      label={label}
      description={description}
      checked={form.values()[name]}
      onCheckedChange={(checked) => {
        form.setValue(name, checked);
        if (name === "unique" && checked) form.setValue("filterable", true);
      }}
    />
  );

  return (
    <SchemaDialog
      trigger="Add field"
      title={`Add field to ${props.model.displayName}`}
      open={open()}
      onOpenChange={setOpen}
      onSubmit={() => void form.submit()}
      submitLabel="Add field"
      submitting={form.isSubmitting()}
    >
      <SelectField
        label="Type"
        options={FIELD_TYPES.map((value) => ({ value, label: TYPE_LABELS[value] }))}
        value={type()}
        onValueChange={(value) => form.setValue("type", (value ?? "string") as FieldType)}
      />
      <TextField
        label="Display name"
        value={form.values().displayName}
        onValueChange={(value) => {
          form.setValue("displayName", value);
          if (!apiIdEdited()) form.setValue("apiId", toFieldApiId(value));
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
      <Show when={type() === "reference"}>
        <MultiSelectField
          label="Allowed models"
          options={optionsOf((m) => m.kind !== "component")}
          value={form.values().allowedModelIds}
          onValueChange={(value) => form.setValue("allowedModelIds", value)}
        />
      </Show>
      <Show when={type() === "component"}>
        <MultiSelectField
          label="Allowed components"
          options={optionsOf((m) => m.kind === "component")}
          value={form.values().allowedComponentIds}
          onValueChange={(value) => form.setValue("allowedComponentIds", value)}
        />
      </Show>
      <Show when={type() === "enum"}>
        <SelectField
          label="Enumeration"
          options={workspace().snapshot.enumerations.map((e) => ({
            value: e.id,
            label: e.displayName,
          }))}
          value={form.values().enumerationId}
          onValueChange={(value) => form.setValue("enumerationId", value)}
        />
      </Show>
      <Show when={type() === "slug"}>
        <SelectField
          label="Generate from"
          placeholder="Type the slug by hand"
          options={props.model.fields
            .filter((f) => f.type === "string")
            .map((f) => ({ value: f.id, label: f.displayName }))}
          value={form.values().slugSourceFieldId}
          onValueChange={(value) => form.setValue("slugSourceFieldId", value)}
        />
      </Show>
      <div class="grid grid-cols-1 gap-3 rounded-lg border border-line p-3">
        {flag("required", "Required", "Must have a value to publish")}
        <Show when={UNIQUE_CAPABLE_TYPES[type()]}>
          {flag("unique", "Unique", "No two published entries share a value")}
        </Show>
        <Show when={!NON_LOCALIZABLE_TYPES[type()]}>
          {flag("localized", "Localized", "A value per locale")}
        </Show>
        <Show when={INDEXABLE_TYPES[type()]}>
          {flag("filterable", "Filterable", "Can be filtered and sorted in the API")}
        </Show>
        <Show when={SEARCHABLE_TYPES[type()]}>
          {flag("searchable", "Searchable", "Included in full-text search")}
        </Show>
        {flag("list", "List", "Holds several values")}
        <Show when={type() === "string"}>
          {flag("isTitle", "Title field", "Names entries in lists")}
        </Show>
      </div>
      <Show when={STRING_LIKE[type()]}>
        <div class="grid grid-cols-2 gap-3">
          <NumberField
            label="Min length"
            value={form.values().minLength}
            onValueChange={(value) => form.setValue("minLength", value)}
          />
          <NumberField
            label="Max length"
            value={form.values().maxLength}
            onValueChange={(value) => form.setValue("maxLength", value)}
          />
        </div>
        <TextField
          label="Pattern"
          description="A regular expression the value must match"
          value={form.values().pattern}
          onValueChange={(value) => form.setValue("pattern", value)}
        />
      </Show>
      <Show when={type() === "int" || type() === "float"}>
        <div class="grid grid-cols-2 gap-3">
          <NumberField
            label="Minimum"
            value={form.values().min}
            onValueChange={(value) => form.setValue("min", value)}
          />
          <NumberField
            label="Maximum"
            value={form.values().max}
            onValueChange={(value) => form.setValue("max", value)}
          />
        </div>
      </Show>
      <IssueList issues={issues()} />
    </SchemaDialog>
  );
}
