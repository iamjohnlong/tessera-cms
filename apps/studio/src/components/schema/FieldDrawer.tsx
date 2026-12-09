import {
  FIELD_TYPES,
  type FieldCondition,
  type FieldConfig,
  type FieldDef,
  type FieldType,
  INDEXABLE_TYPES,
  type ModelDef,
  NON_LOCALIZABLE_TYPES,
  newId,
  SEARCHABLE_TYPES,
  toFieldApiId,
  UNIQUE_CAPABLE_TYPES,
  VARIANT_CAPABLE_TYPES,
  type Validations,
} from "@tessera/core";
import {
  Button,
  Icon,
  MultiSelectField,
  NumberField,
  SelectField,
  SwitchField,
  TextField,
} from "@tessera/ui";
import { isStegaField } from "@tessera/visual-editing/stega";
import { createSignal, For, Show } from "solid-js";
import { FieldAppearance } from "~/components/apps/FieldAppearance";
import { type RemoteConfigValues, RemoteFieldConfig } from "~/components/remote/RemoteFieldConfig";
import { TermSelectField } from "~/components/taxonomies/TermPicker";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { ConditionsSection } from "./ConditionBuilder";
import { GROUP_KIND_META, TYPE_GROUPS, TYPE_LABELS, TYPE_META } from "./labels";
import { IssueList, useSchemaEdit } from "./schemaEdit";
import { FormSection, SchemaDrawer, TypeChip } from "./schemaUi";

/** The group select's value for a field without a group (group ids start with `grp_`). */
const NO_GROUP = "none";

/** `RemoteConfigValues`: a remote or external reference field's source, type and request. */
interface FieldFormValues extends Record<string, unknown>, RemoteConfigValues {
  type: FieldType;
  displayName: string;
  apiId: string;
  description: string;
  required: boolean;
  unique: boolean;
  localized: boolean;
  filterable: boolean;
  searchable: boolean;
  /** Variants (docs/VARIANTS.md): the value can differ per variant. */
  variant: boolean;
  list: boolean;
  isTitle: boolean;
  allowedModelIds: string[];
  allowedComponentIds: string[];
  allowedMimeTypes: string[];
  enumerationId: string | null;
  slugSourceFieldId: string | null;
  /** Taxonomy fields (docs/TAXONOMIES.md). */
  taxonomyId: string | null;
  leafOnly: boolean;
  rootTermId: string | null;
  /** Visual editing (docs/VISUAL-EDITING.md): off sets `config.stega: false`. */
  visualEditing: boolean;
  minLength: number | null;
  maxLength: number | null;
  min: number | null;
  max: number | null;
  pattern: string;
  groupId: string;
  /** Conditional fields (ConditionBuilder.tsx). */
  showWhen: FieldCondition | null;
  requiredWhen: FieldCondition | null;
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
    variant: field?.variant ?? false,
    list: field?.list ?? false,
    isTitle,
    allowedModelIds: field?.config?.allowedModelIds ?? [],
    allowedComponentIds: field?.config?.allowedComponentIds ?? [],
    allowedMimeTypes: field?.config?.allowedMimeTypes ?? [],
    enumerationId: field?.config?.enumerationId ?? null,
    slugSourceFieldId: field?.config?.slugSourceFieldId ?? null,
    taxonomyId: field?.config?.taxonomyId ?? null,
    leafOnly: field?.config?.leafOnly ?? false,
    rootTermId: field?.config?.rootTermId ?? null,
    visualEditing: field?.config?.stega !== false,
    minLength: field?.validations?.minLength ?? null,
    maxLength: field?.validations?.maxLength ?? null,
    min: field?.validations?.min ?? null,
    max: field?.validations?.max ?? null,
    pattern: field?.validations?.pattern?.regex ?? "",
    groupId: field?.groupId ?? NO_GROUP,
    showWhen: field?.config?.showWhen ?? null,
    requiredWhen: field?.config?.requiredWhen ?? null,
    remoteSourceId: field?.config?.remoteSourceId ?? null,
    remoteType: field?.config?.remoteType ?? null,
    remoteRequest: field?.config?.remoteRequest ?? null,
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
  if (values.type === "taxonomy" && values.taxonomyId) {
    config.taxonomyId = values.taxonomyId;
    if (values.leafOnly) config.leafOnly = true;
    if (values.rootTermId) config.rootTermId = values.rootTermId;
  }
  if (isStegaField({ type: values.type }) && !values.visualEditing) config.stega = false;
  if (values.type === "remote" || values.type === "externalReference") {
    if (values.remoteSourceId) config.remoteSourceId = values.remoteSourceId;
    if (values.remoteType) config.remoteType = values.remoteType;
    if (values.type === "remote" && values.remoteRequest) {
      config.remoteRequest = values.remoteRequest;
    }
  }
  if (values.showWhen) config.showWhen = values.showWhen;
  if (values.requiredWhen) config.requiredWhen = values.requiredWhen;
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
    // Taxonomy fields are always filterable: their terms are indexed for `_descendants_of`.
    filterable: values.filterable || values.unique || values.type === "taxonomy",
    searchable: values.searchable,
    ...(description ? { description } : {}),
    ...(base && "initialValue" in base ? { initialValue: base.initialValue } : {}),
    ...(Object.keys(validations).length > 0 ? { validations } : {}),
    ...(Object.keys(config).length > 0 ? { config } : {}),
    ...(values.groupId !== NO_GROUP ? { groupId: values.groupId } : {}),
    ...(values.variant && !values.unique ? { variant: true } : {}),
  };
}

type Flag =
  | "required"
  | "unique"
  | "localized"
  | "filterable"
  | "searchable"
  | "list"
  | "isTitle"
  | "variant";

/** Types whose fields have a "Configuration" section. */
const CONFIGURABLE: Partial<Record<FieldType, true>> = {
  reference: true,
  richText: true,
  asset: true,
  component: true,
  enum: true,
  slug: true,
  taxonomy: true,
  remote: true,
  externalReference: true,
};

/**
 * Adds a field to `model`, or edits `field` when given. Adding starts with a type picker; a
 * field's type can't change. `triggerRef` lets a field's row open its editor on click.
 */
export function FieldDrawer(props: {
  model: ModelDef;
  field?: FieldDef;
  trigger?: string;
  triggerRef?: (element: HTMLButtonElement) => void;
}) {
  const workspace = useWorkspace();
  const edit = useSchemaEdit();
  const [open, setOpen] = createSignal(false);
  const [picking, setPicking] = createSignal(false);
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
      setPicking(props.field === undefined);
    }
    setOpen(next);
  };

  const type = () => form.values().type;
  const modelOptions = (include: (model: ModelDef) => boolean) =>
    workspace()
      .snapshot.models.filter(include)
      .map((model) => ({ value: model.id, label: model.displayName }));
  const flag = (name: Flag, label: string, description: string) => (
    <div class="px-3.5 py-3">
      <SwitchField
        label={label}
        description={description}
        checked={form.values()[name]}
        onCheckedChange={(checked) => {
          form.setValue(name, checked);
          if (name === "unique" && checked) {
            form.setValue("filterable", true);
            form.setValue("variant", false);
          }
          if (name === "variant" && checked) form.setValue("unique", false);
        }}
      />
    </div>
  );

  return (
    <SchemaDrawer
      trigger={
        props.field ? <Icon name="pencil" class="size-3.5" /> : (props.trigger ?? "Add field")
      }
      triggerLabel={props.field ? `Edit field ${props.field.apiId}` : undefined}
      triggerVariant={props.field ? "ghost" : props.trigger ? "outline" : "solid"}
      triggerSize={props.field ? "sm" : undefined}
      triggerIconOnly={props.field !== undefined}
      triggerRef={props.triggerRef}
      wide
      title={
        props.field ? `Edit ${props.field.displayName}` : `Add field to ${props.model.displayName}`
      }
      description={
        props.field
          ? `${TYPE_LABELS[type()]} field. To change its type, delete it and add a new one.`
          : picking()
            ? "Choose what kind of content the field holds."
            : "Name it, then choose how it behaves."
      }
      icon={
        <Show
          when={props.field}
          fallback={
            <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
              <Icon name="plus" class="size-[18px]" />
            </span>
          }
        >
          <TypeChip type={type()} size="md" />
        </Show>
      }
      open={open()}
      onOpenChange={onOpenChange}
      onSubmit={() => void form.submit()}
      submitLabel={props.field ? "Save field" : "Add field"}
      submitting={form.isSubmitting()}
      submitDisabled={picking()}
    >
      <Show
        when={!picking()}
        fallback={
          <fieldset class="flex flex-col gap-5">
            <legend class="sr-only">Type</legend>
            <For each={Object.entries(TYPE_GROUPS)}>
              {([group, label]) => (
                <div class="flex flex-col gap-2">
                  <h3 class="text-xs font-medium text-muted">{label}</h3>
                  <div class="grid gap-2 sm:grid-cols-2">
                    <For each={FIELD_TYPES.filter((value) => TYPE_META[value].group === group)}>
                      {(value) => (
                        <button
                          type="button"
                          aria-pressed={type() === value ? "true" : "false"}
                          aria-label={TYPE_LABELS[value]}
                          class="flex items-center gap-3 rounded-lg border border-line bg-surface p-2.5 text-left shadow-xs transition-colors hover:border-zinc-300 hover:bg-canvas/60 focus-visible:outline-2 focus-visible:outline-brand aria-pressed:border-brand aria-pressed:ring-1 aria-pressed:ring-brand dark:hover:border-zinc-700"
                          onClick={() => {
                            form.setValue("type", value);
                            setPicking(false);
                          }}
                        >
                          <TypeChip type={value} size="md" />
                          <span class="flex min-w-0 flex-col">
                            <span class="truncate text-[0.8125rem] font-medium">
                              {TYPE_LABELS[value]}
                            </span>
                            <span class="line-clamp-2 text-xs text-muted">
                              {TYPE_META[value].description}
                            </span>
                          </span>
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              )}
            </For>
          </fieldset>
        }
      >
        <FormSection title="Basics">
          <Show when={!props.field}>
            <div class="flex items-center gap-3 rounded-lg border border-line bg-canvas/50 px-3 py-2.5">
              <TypeChip type={type()} />
              <div class="flex min-w-0 flex-1 flex-col">
                <span class="text-[0.8125rem] font-medium">{TYPE_LABELS[type()]}</span>
                <span class="text-xs text-muted">{TYPE_META[type()].description}</span>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
                Change type
              </Button>
            </div>
          </Show>
          <div class="grid grid-cols-2 gap-3">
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
          </div>
          <TextField
            label="Help text"
            description="Shown to editors under the field."
            value={form.values().description}
            onValueChange={(value) => form.setValue("description", value)}
          />
          <Show when={(props.model.groups ?? []).length > 0}>
            <SelectField
              label="Group"
              description="Where the field appears in the entry editor."
              options={[
                { value: NO_GROUP, label: "No group" },
                ...(props.model.groups ?? []).map((group) => ({
                  value: group.id,
                  label: `${group.displayName} (${GROUP_KIND_META[group.kind].label.toLowerCase()})`,
                })),
              ]}
              value={form.values().groupId}
              onValueChange={(value) => form.setValue("groupId", value ?? NO_GROUP)}
            />
          </Show>
        </FormSection>
        <Show when={CONFIGURABLE[type()]}>
          <FormSection title="Configuration">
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
            <Show when={type() === "taxonomy"}>
              <SelectField
                label="Taxonomy"
                description="Editors tag entries with this taxonomy's terms."
                placeholder={
                  (workspace().snapshot.taxonomies ?? []).length > 0
                    ? "Choose a taxonomy"
                    : "Create a taxonomy in the schema list first"
                }
                options={(workspace().snapshot.taxonomies ?? []).map((taxonomy) => ({
                  value: taxonomy.id,
                  label: taxonomy.displayName,
                }))}
                value={form.values().taxonomyId}
                onValueChange={(value) => {
                  if (value !== form.values().taxonomyId) form.setValue("rootTermId", null);
                  form.setValue("taxonomyId", value);
                }}
              />
              <Show when={form.values().taxonomyId}>
                {(taxonomyId) => (
                  <>
                    <TermSelectField
                      label="Limit to a subtree"
                      description="Only this term and the terms below it can be picked."
                      placeholder="Any term"
                      taxonomyId={taxonomyId()}
                      locale={workspace().environment.defaultLocale}
                      value={form.values().rootTermId}
                      onChange={(value) => form.setValue("rootTermId", value)}
                    />
                    <div class="rounded-lg border border-line px-3.5 py-3">
                      <SwitchField
                        label="Only leaf terms"
                        description="Terms with terms below them can't be picked, only the most specific ones."
                        checked={form.values().leafOnly}
                        onCheckedChange={(checked) => form.setValue("leafOnly", checked)}
                      />
                    </div>
                  </>
                )}
              </Show>
            </Show>
            <Show when={type() === "remote" || type() === "externalReference"}>
              <RemoteFieldConfig
                type={type() === "remote" ? "remote" : "externalReference"}
                model={props.model}
                list={form.values().list}
                remoteSourceId={form.values().remoteSourceId}
                remoteType={form.values().remoteType}
                remoteRequest={form.values().remoteRequest}
                onChange={(patch) => {
                  if ("remoteSourceId" in patch) {
                    form.setValue("remoteSourceId", patch.remoteSourceId ?? null);
                  }
                  if ("remoteType" in patch) form.setValue("remoteType", patch.remoteType ?? null);
                  if ("remoteRequest" in patch) {
                    form.setValue("remoteRequest", patch.remoteRequest ?? null);
                  }
                }}
              />
            </Show>
          </FormSection>
        </Show>
        <FormSection title="Settings">
          <div class="flex flex-col divide-y divide-line rounded-lg border border-line">
            {/* A remote field is fetched, not entered: it can't be required. */}
            <Show when={type() !== "remote"}>
              {flag("required", "Required", "Must have a value to publish")}
            </Show>
            <Show when={UNIQUE_CAPABLE_TYPES[type()]}>
              {flag("unique", "Unique", "No two published entries share a value")}
            </Show>
            <Show when={!NON_LOCALIZABLE_TYPES[type()]}>
              {flag(
                "localized",
                "Localized",
                // Components are translated one of two ways (docs/LOCALIZATION.md).
                type() === "component"
                  ? "Off: the blocks are shared by every locale, and only the fields marked localized inside them are translated. On: each locale has its own blocks, added, ordered and filled in separately."
                  : props.model.kind === "component"
                    ? "A value per locale wherever this component is used in shared blocks. In a localized component field each locale has its own blocks anyway."
                    : "A value per locale",
              )}
            </Show>
            <Show when={INDEXABLE_TYPES[type()] && type() !== "taxonomy"}>
              {flag("filterable", "Filterable", "Can be filtered and sorted in the API")}
            </Show>
            <Show when={type() === "taxonomy"}>
              <div class="px-3.5 py-3">
                <SwitchField
                  label="Filterable"
                  description="Always on for taxonomy fields: their terms are indexed, so the API can filter by a term and everything below it (_descendants_of)."
                  disabled
                  checked
                  onCheckedChange={() => undefined}
                />
              </div>
            </Show>
            <Show when={SEARCHABLE_TYPES[type()]}>
              {flag("searchable", "Searchable", "Included in full-text search")}
            </Show>
            {/* Variants (docs/VARIANTS.md): models with variants mark the fields that vary. */}
            <Show when={props.model.variants && VARIANT_CAPABLE_TYPES[type()]}>
              {flag("variant", "Variant field", "Variants of an entry can give it their own value")}
            </Show>
            <Show when={isStegaField({ type: type() })}>
              <div class="px-3.5 py-3">
                <SwitchField
                  label="Visual editing"
                  description="In previews, the text carries invisible markers so a click on it opens this field. Turn off for text used as an id, a class name or an attribute."
                  checked={form.values().visualEditing}
                  onCheckedChange={(checked) => form.setValue("visualEditing", checked)}
                />
              </div>
            </Show>
            {flag("list", "List", "Holds several values")}
            <Show when={type() === "string"}>
              {flag("isTitle", "Title field", "Names entries in lists")}
            </Show>
          </div>
        </FormSection>
        <ConditionsSection
          model={props.model}
          fieldId={props.field?.id}
          showWhen={form.values().showWhen}
          requiredWhen={form.values().requiredWhen}
          onShowWhenChange={(condition) => form.setValue("showWhen", condition)}
          onRequiredWhenChange={(condition) => form.setValue("requiredWhen", condition)}
          alwaysRequired={form.values().required}
        />
        {/* Apps: a field app instead of the built-in editor (components/apps). */}
        <Show when={props.field}>
          {(field) => <FieldAppearance model={props.model} field={field()} />}
        </Show>
        <Show when={STRING_LIKE[type()]}>
          <FormSection title="Validation">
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
          </FormSection>
        </Show>
        <Show when={type() === "int" || type() === "float"}>
          <FormSection title="Validation">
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
          </FormSection>
        </Show>
        <IssueList issues={issues()} />
      </Show>
    </SchemaDrawer>
  );
}
