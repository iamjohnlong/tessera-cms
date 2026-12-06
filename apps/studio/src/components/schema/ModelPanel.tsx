import { useNavigate } from "@tanstack/solid-router";
import {
  type FieldDef,
  type ModelDef,
  type ModelKind,
  newId,
  pluralize,
  toModelApiId,
} from "@tessera/core";
import { Badge, Button, FormDrawer, SelectField, TextField } from "@tessera/ui";
import { createSignal, For, Show } from "solid-js";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { FieldDrawer } from "./FieldDrawer";
import { KIND_LABELS, TYPE_LABELS } from "./labels";
import { IssueList, useSchemaEdit } from "./schemaEdit";

export function ModelDetail(props: { model: ModelDef }) {
  const workspace = useWorkspace();
  const canEdit = () => workspace().permissions.includes("schema:write");
  const edit = useSchemaEdit();

  const withModel = (model: ModelDef) => {
    const snapshot = workspace().snapshot;
    return { ...snapshot, models: snapshot.models.map((m) => (m.id === model.id ? model : m)) };
  };

  const move = (from: number, to: number) => {
    const fields = [...props.model.fields];
    const [field] = fields.splice(from, 1);
    if (!field) return;
    fields.splice(to, 0, field);
    void edit(
      `Reorder fields of ${props.model.apiId}`,
      withModel({ ...props.model, fields }),
      "Fields reordered",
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

  return (
    <div class="flex flex-col gap-4">
      <div class="flex items-start justify-between gap-4">
        <div>
          <h1 class="flex items-center gap-2 text-xl font-semibold">
            {props.model.displayName} <Badge>{KIND_LABELS[props.model.kind]}</Badge>
          </h1>
          <p class="font-mono text-xs text-muted">
            {props.model.apiId} · {props.model.pluralApiId}
          </p>
          <Show when={props.model.description}>
            <p class="mt-1 text-sm text-muted">{props.model.description}</p>
          </Show>
        </div>
        <Show when={canEdit()}>
          <div class="flex gap-2">
            <Button
              variant="destructive"
              data-agent-confirm="Deletes this model and all its entries"
              onClick={deleteModel}
            >
              Delete model
            </Button>
            <ModelDrawer model={props.model} />
            <FieldDrawer model={props.model} />
          </div>
        </Show>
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
            {(field, index) => (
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
                <td class="px-3 py-2">
                  <div class="flex flex-wrap gap-1">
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
                  </div>
                </td>
                <td class="px-3 py-2">
                  <Show when={canEdit()}>
                    <div class="flex justify-end gap-1">
                      <Button
                        variant="outline"
                        aria-label={`Move ${field.apiId} up`}
                        disabled={index() === 0}
                        onClick={() => move(index(), index() - 1)}
                      >
                        ↑
                      </Button>
                      <Button
                        variant="outline"
                        aria-label={`Move ${field.apiId} down`}
                        disabled={index() === props.model.fields.length - 1}
                        onClick={() => move(index(), index() + 1)}
                      >
                        ↓
                      </Button>
                      <FieldDrawer model={props.model} field={field} />
                      <Button
                        variant="outline"
                        aria-label={`Delete field ${field.apiId}`}
                        onClick={() => deleteField(field)}
                      >
                        Delete
                      </Button>
                    </div>
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
    </div>
  );
}

interface ModelFormValues extends Record<string, unknown> {
  displayName: string;
  apiId: string;
  pluralApiId: string;
  description: string;
  kind: ModelKind;
  titleFieldId: string | null;
}

/** Creates a model, or edits `model` when given. A model's kind can't change. */
export function ModelDrawer(props: { model?: ModelDef }) {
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
    kind: props.model?.kind ?? "model",
    titleFieldId: props.model?.titleFieldId ?? null,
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
        fields: props.model?.fields ?? [],
        ...(description ? { description } : {}),
        ...(values.titleFieldId ? { titleFieldId: values.titleFieldId } : {}),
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

  return (
    <FormDrawer
      trigger={props.model ? "Edit model" : "Add model"}
      triggerVariant={props.model ? "outline" : "solid"}
      title={props.model ? `Edit ${props.model.displayName}` : "Add model"}
      open={open()}
      onOpenChange={onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel={props.model ? "Save model" : "Create model"}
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
      <TextField
        label="Description"
        value={form.values().description}
        onValueChange={(value) => form.setValue("description", value)}
      />
      <SelectField
        label="Kind"
        disabled={props.model !== undefined}
        options={Object.entries(KIND_LABELS).map(([value, label]) => ({ value, label }))}
        value={form.values().kind}
        onValueChange={(value) => form.setValue("kind", (value ?? "model") as ModelKind)}
      />
      <Show when={props.model}>
        {(model) => (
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
        )}
      </Show>
      <IssueList issues={issues()} />
    </FormDrawer>
  );
}
