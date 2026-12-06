import {
  FIELD_TYPES,
  type FieldConfig,
  type FieldDef,
  type FieldType,
  INDEXABLE_TYPES,
  type ModelDef,
  NON_LOCALIZABLE_TYPES,
  newId,
  SEARCHABLE_TYPES,
  UNIQUE_CAPABLE_TYPES,
  type Validations,
} from "@tessera/core";
import {
  FormDrawer,
  MultiSelectField,
  NumberField,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera/ui";
import { createSignal, Show } from "solid-js";
import { createForm } from "~/lib/form";
import { toFieldApiId } from "~/lib/naming";
import { useWorkspace } from "~/lib/workspace";
import { TYPE_LABELS } from "./labels";
import { IssueList, useSchemaEdit } from "./schemaEdit";

interface FieldFormValues extends Record<string, unknown> {
  type: FieldType;
  displayName: string;
  apiId: string;
  description: string;
  required: boolean;
  unique: boolean;
  localized: boolean;
  filterable: boolean;
  searchable: boolean;
  list: boolean;
  isTitle: boolean;
  allowedModelIds: string[];
  allowedComponentIds: string[];
  allowedMimeTypes: string[];
  enumerationId: string | null;
  slugSourceFieldId: string | null;
  minLength: number | null;
  maxLength: number | null;
  min: number | null;
  max: number | null;
  pattern: string;
}

/** File types an asset field can be limited to. */
const FILE_TYPE_OPTIONS = [
  { value: "image/*", label: "Images" },
  { value: "video/*", label: "Videos" },
  { value: "audio/*", label: "Audio" },
  { value: "application/pdf", label: "PDF documents" },
];

const STRING_LIKE: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  email: true,
  url: true,
};

function toFormValues(field: FieldDef | undefined, isTitle: boolean): FieldFormValues {
  return {
    type: field?.type ?? "string",
    displayName: field?.displayName ?? "",
    apiId: field?.apiId ?? "",
    description: field?.description ?? "",
    required: field?.required ?? false,
    unique: field?.unique ?? false,
    localized: field?.localized ?? false,
    filterable: field?.filterable ?? false,
    searchable: field?.searchable ?? false,
    list: field?.list ?? false,
    isTitle,
    allowedModelIds: field?.config?.allowedModelIds ?? [],
    allowedComponentIds: field?.config?.allowedComponentIds ?? [],
    allowedMimeTypes: field?.config?.allowedMimeTypes ?? [],
    enumerationId: field?.config?.enumerationId ?? null,
    slugSourceFieldId: field?.config?.slugSourceFieldId ?? null,
    minLength: field?.validations?.minLength ?? null,
    maxLength: field?.validations?.maxLength ?? null,
    min: field?.validations?.min ?? null,
    max: field?.validations?.max ?? null,
    pattern: field?.validations?.pattern?.regex ?? "",
  };
}

/**
 * The field the form describes. Settings the form doesn't show (visibility, initial value, list
 * item counts, a pattern's flags and message) carry over from `base`.
 */
function fromFormValues(values: FieldFormValues, base: FieldDef | undefined): FieldDef {
  const {
    minLength: _a,
    maxLength: _b,
    min: _c,
    max: _d,
    pattern,
    ...kept
  } = base?.validations ?? {};
  const validations: Validations = { ...kept };
  if (values.minLength !== null) validations.minLength = values.minLength;
  if (values.maxLength !== null) validations.maxLength = values.maxLength;
  if (values.min !== null) validations.min = values.min;
  if (values.max !== null) validations.max = values.max;
  const regex = values.pattern.trim();
  if (regex) validations.pattern = pattern?.regex === regex ? pattern : { regex };
  const config: FieldConfig = {};
  if (values.type === "reference") config.allowedModelIds = values.allowedModelIds;
  if (values.type === "richText" && values.allowedModelIds.length > 0) {
    config.allowedModelIds = values.allowedModelIds;
  }
  if (values.type === "component") config.allowedComponentIds = values.allowedComponentIds;
  if (values.type === "asset" && values.allowedMimeTypes.length > 0) {
    config.allowedMimeTypes = values.allowedMimeTypes;
  }
  if (values.type === "enum" && values.enumerationId) config.enumerationId = values.enumerationId;
  if (values.type === "slug" && values.slugSourceFieldId) {
    config.slugSourceFieldId = values.slugSourceFieldId;
  }
  const description = values.description.trim();
  return {
    id: base?.id ?? newId("fld"),
    apiId: values.apiId,
    displayName: values.displayName.trim(),
    type: values.type,
    list: values.list,
    required: values.required,
    unique: values.unique,
    localized: values.localized,
    visibility: base?.visibility ?? "readWrite",
    filterable: values.filterable || values.unique,
    searchable: values.searchable,
    ...(description ? { description } : {}),
    ...(base && "initialValue" in base ? { initialValue: base.initialValue } : {}),
    ...(Object.keys(validations).length > 0 ? { validations } : {}),
    ...(Object.keys(config).length > 0 ? { config } : {}),
  };
}

type Flag = "required" | "unique" | "localized" | "filterable" | "searchable" | "list" | "isTitle";

/** Adds a field to `model`, or edits `field` when given. A field's type can't change. */
export function FieldDrawer(props: { model: ModelDef; field?: FieldDef }) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const [open, setOpen] = createSignal(false);
  const [issues, setIssues] = createSignal<string[]>([]);
  const [apiIdEdited, setApiIdEdited] = createSignal(false);

  const isTitleField = () =>
    props.field !== undefined && props.model.titleFieldId === props.field.id;
  const form = createForm<FieldFormValues>({
    defaultValues: toFormValues(props.field, isTitleField()),
    onSubmit: async (values) => {
      const field = fromFormValues(values, props.field);
      const { titleFieldId, ...rest } = props.model;
      const keepsTitle = titleFieldId !== undefined && titleFieldId !== props.field?.id;
      const model: ModelDef = {
        ...rest,
        fields: props.field
          ? rest.fields.map((existing) => (existing.id === field.id ? field : existing))
          : [...rest.fields, field],
        ...(values.isTitle ? { titleFieldId: field.id } : keepsTitle ? { titleFieldId } : {}),
      };
      const snapshot = workspace().snapshot;
      const result = await edit(
        `${props.field ? "Update" : "Add"} field ${props.model.apiId}.${field.apiId}`,
        { ...snapshot, models: snapshot.models.map((m) => (m.id === model.id ? model : m)) },
        `${props.field ? "Updated" : "Added"} ${field.displayName}`,
      );
      if (result === null) return;
      setIssues(result);
      if (result.length === 0) setOpen(false);
    },
  });

  const onOpenChange = (next: boolean) => {
    if (next) {
      form.reset(toFormValues(props.field, isTitleField()));
      setIssues([]);
      setApiIdEdited(props.field !== undefined);
    }
    setOpen(next);
  };

  const type = () => form.values().type;
  const modelOptions = (include: (model: ModelDef) => boolean) =>
    workspace()
      .snapshot.models.filter(include)
      .map((model) => ({ value: model.id, label: model.displayName }));
  const flag = (name: Flag, label: string, description: string) => (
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
    <FormDrawer
      trigger={props.field ? "Edit" : "Add field"}
      triggerLabel={props.field ? `Edit field ${props.field.apiId}` : undefined}
      triggerVariant={props.field ? "outline" : "solid"}
      title={
        props.field ? `Edit ${props.field.displayName}` : `Add field to ${props.model.displayName}`
      }
      open={open()}
      onOpenChange={onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel={props.field ? "Save field" : "Add field"}
      submitting={form.isSubmitting()}
    >
      <SelectField
        label="Type"
        description={
          props.field ? "To change the type, delete the field and add a new one." : undefined
        }
        disabled={props.field !== undefined}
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
      <TextField
        label="Help text"
        description="Shown to editors under the field."
        value={form.values().description}
        onValueChange={(value) => form.setValue("description", value)}
      />
      <Show when={type() === "reference"}>
        <MultiSelectField
          label="Allowed models"
          options={modelOptions((model) => model.kind !== "component")}
          value={form.values().allowedModelIds}
          onValueChange={(value) => form.setValue("allowedModelIds", value)}
        />
      </Show>
      <Show when={type() === "richText"}>
        <MultiSelectField
          label="Embeddable models"
          description="Editors can embed entries of these models in the text. Leave empty for none."
          placeholder="None"
          options={modelOptions((model) => model.kind !== "component")}
          value={form.values().allowedModelIds}
          onValueChange={(value) => form.setValue("allowedModelIds", value)}
        />
      </Show>
      <Show when={type() === "asset"}>
        <MultiSelectField
          label="Allowed file types"
          description="Leave empty to allow any file."
          placeholder="Any file"
          options={FILE_TYPE_OPTIONS}
          value={form.values().allowedMimeTypes}
          onValueChange={(value) => form.setValue("allowedMimeTypes", value)}
        />
      </Show>
      <Show when={type() === "component"}>
        <MultiSelectField
          label="Allowed components"
          options={modelOptions((model) => model.kind === "component")}
          value={form.values().allowedComponentIds}
          onValueChange={(value) => form.setValue("allowedComponentIds", value)}
        />
      </Show>
      <Show when={type() === "enum"}>
        <SelectField
          label="Enumeration"
          options={workspace().snapshot.enumerations.map((enumeration) => ({
            value: enumeration.id,
            label: enumeration.displayName,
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
    </FormDrawer>
  );
}
