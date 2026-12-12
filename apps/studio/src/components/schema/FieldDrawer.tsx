import {
  type AssetRules,
  CODE_LANGUAGE_LABELS,
  CODE_LANGUAGES,
  FIELD_TYPES,
  type FieldCondition,
  type FieldConfig,
  type FieldDef,
  type FieldType,
  GEO_INDEXABLE_TYPES,
  INDEXABLE_TYPES,
  jsonSchemaProblem,
  type ModelDef,
  NON_LOCALIZABLE_TYPES,
  newId,
  renderSlugTemplate,
  SEARCHABLE_TYPES,
  slugTemplateFromApiIds,
  slugTemplatePieces,
  slugTemplateToApiIds,
  toFieldApiId,
  UNIQUE_CAPABLE_TYPES,
  VARIANT_CAPABLE_TYPES,
  type Validations,
} from "@tessera-cms/core";
import {
  Button,
  Icon,
  MultiSelectField,
  NumberField,
  SelectField,
  SwitchField,
  TextAreaField,
  TextField,
} from "@tessera-cms/ui";
import { isStegaField } from "@tessera-cms/visual-editing/stega";
import { createSignal, For, Show } from "solid-js";
import { FieldAppearance } from "~/components/apps/FieldAppearance";
import { type RemoteConfigValues, RemoteFieldConfig } from "~/components/remote/RemoteFieldConfig";
import { TermSelectField } from "~/components/taxonomies/TermPicker";
import { t } from "~/i18n";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { ConditionsSection } from "./ConditionBuilder";
import { CustomValidatorsSection } from "./CustomValidatorsField";
import { GROUP_KIND_META, TYPE_GROUPS, TYPE_LABELS, TYPE_META } from "./labels";
import { IssueList, useSchemaEdit } from "./schemaEdit";
import { FormSection, SchemaDrawer, TypeChip } from "./schemaUi";
import {
  InverseFieldNote,
  type InverseSettings,
  inverseSettingsOf,
  TwoWaySection,
  withInverseFields,
} from "./TwoWayReference";

/** The group select's value for a field without a group (group ids start with `grp_`). */
const NO_GROUP = "none";

/** `RemoteConfigValues`: a remote or external reference field's source, type and request. */
interface FieldFormValues extends Record<string, unknown>, RemoteConfigValues {
  type: FieldType;
  displayName: string;
  apiId: string;
  description: string;
  /** FS-06: the empty input's hint, and what AI writers are told (they fall back to help text). */
  placeholder: string;
  aiInstructions: string;
  /** FS-08. */
  deprecated: boolean;
  deprecationReason: string;
  /** Slug fields (FT-04): the template by apiId, like `{category.slug}/{title}`. */
  slugTemplate: string;
  /** JSON fields (FT-09): the JSON Schema's text. */
  jsonSchema: string;
  /** Code fields (FT-19). */
  codeLanguage: string | null;
  /** Asset fields (FS-03): sizes in KB, dimensions in pixels, ratio like 16:9. */
  minKb: number | null;
  maxKb: number | null;
  minWidth: number | null;
  maxWidth: number | null;
  minHeight: number | null;
  maxHeight: number | null;
  aspectRatio: string;
  /** FS-05: what existing entries without a value get when the field becomes required. */
  migrationValue: string;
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
  /** Rich text fields (docs/RICH-TEXT.md): library assets may be embedded. */
  allowAssetEmbeds: boolean;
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
  /** Custom validators (docs/CUSTOM-VALIDATORS.md), by id (`cvl_…`). */
  customValidators: string[];
  groupId: string;
  /** Conditional fields (ConditionBuilder.tsx). */
  showWhen: FieldCondition | null;
  requiredWhen: FieldCondition | null;
  /** Two-way references (TwoWayReference.tsx): the field's inverse on each referenced model. */
  inverses: InverseSettings;
}

/** File types an asset field can be limited to. */
const FILE_TYPE_OPTIONS = [
  {
    value: "image/*",
    get label() {
      return t("fieldDrawer.images");
    },
  },
  {
    value: "video/*",
    get label() {
      return t("fieldDrawer.videos");
    },
  },
  {
    value: "audio/*",
    get label() {
      return t("common.audio");
    },
  },
  {
    value: "application/pdf",
    get label() {
      return t("fieldDrawer.pdfDocuments");
    },
  },
];

const STRING_LIKE: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  slug: true,
  code: true,
  email: true,
  url: true,
};

function toFormValues(
  field: FieldDef | undefined,
  isTitle: boolean,
  /** The field's slug template by apiId (slugTemplateToApiIds). */
  slugTemplate = "",
  inverses: InverseSettings = {},
): FieldFormValues {
  const rules = field?.config?.assetRules;
  return {
    type: field?.type ?? "string",
    displayName: field?.displayName ?? "",
    apiId: field?.apiId ?? "",
    description: field?.description ?? "",
    placeholder: field?.placeholder ?? "",
    aiInstructions: field?.aiInstructions ?? "",
    deprecated: field?.deprecated ?? false,
    deprecationReason: field?.deprecationReason ?? "",
    slugTemplate,
    jsonSchema: field?.config?.jsonSchema ?? "",
    codeLanguage: field?.config?.codeLanguage ?? null,
    minKb: rules?.minBytes === undefined ? null : rules.minBytes / 1000,
    maxKb: rules?.maxBytes === undefined ? null : rules.maxBytes / 1000,
    minWidth: rules?.minWidth ?? null,
    maxWidth: rules?.maxWidth ?? null,
    minHeight: rules?.minHeight ?? null,
    maxHeight: rules?.maxHeight ?? null,
    aspectRatio: rules?.aspectRatio ?? "",
    migrationValue: "",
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
    allowAssetEmbeds: field?.config?.allowAssetEmbeds ?? false,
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
    customValidators: field?.validations?.custom ?? [],
    groupId: field?.groupId ?? NO_GROUP,
    showWhen: field?.config?.showWhen ?? null,
    requiredWhen: field?.config?.requiredWhen ?? null,
    remoteSourceId: field?.config?.remoteSourceId ?? null,
    remoteType: field?.config?.remoteType ?? null,
    remoteRequest: field?.config?.remoteRequest ?? null,
    inverses,
  };
}

/**
 * The migration value typed in the drawer (FS-05) as the API takes it: JSON for lists and
 * structured types, numbers, true/false, or the text as is (ids, enum and term apiIds). Null when
 * it's empty; the server checks it fits the field.
 */
function parseMigrationValue(
  values: FieldFormValues,
): { value: unknown } | { problem: string } | null {
  const text = values.migrationValue.trim();
  if (!text) return null;
  if (values.list || ["json", "location", "richText", "externalReference"].includes(values.type)) {
    try {
      return { value: JSON.parse(text) };
    } catch {
      return { problem: t("fieldDrawer.writeTheValueToFillExisting") };
    }
  }
  if (values.type === "int" || values.type === "float") {
    const number = Number(text);
    return Number.isFinite(number)
      ? { value: number }
      : { problem: t("fieldDrawer.theValueToFillExistingEntries") };
  }
  if (values.type === "boolean") {
    return text === "true" || text === "false"
      ? { value: text === "true" }
      : { problem: t("fieldDrawer.theValueToFillExistingEntries2") };
  }
  return { value: values.migrationValue };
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
    custom: _e,
    ...kept
  } = base?.validations ?? {};
  const validations: Validations = { ...kept };
  if (values.minLength !== null) validations.minLength = values.minLength;
  if (values.maxLength !== null) validations.maxLength = values.maxLength;
  if (values.min !== null) validations.min = values.min;
  if (values.max !== null) validations.max = values.max;
  const regex = values.pattern.trim();
  if (regex) validations.pattern = pattern?.regex === regex ? pattern : { regex };
  if (values.customValidators.length > 0) validations.custom = values.customValidators;
  const config: FieldConfig = {};
  if (values.type === "reference") config.allowedModelIds = values.allowedModelIds;
  // Two-way references: what a field is the inverse of never changes.
  if (base?.config?.inverseOf) config.inverseOf = base.config.inverseOf;
  if (values.type === "richText" && values.allowedModelIds.length > 0) {
    config.allowedModelIds = values.allowedModelIds;
  }
  // Rich text embeds (docs/RICH-TEXT.md): components, and assets of the allowed file types.
  if (values.type === "richText" && values.allowedComponentIds.length > 0) {
    config.allowedComponentIds = values.allowedComponentIds;
  }
  if (values.type === "richText" && values.allowAssetEmbeds) {
    config.allowAssetEmbeds = true;
    if (values.allowedMimeTypes.length > 0) config.allowedMimeTypes = values.allowedMimeTypes;
  }
  if (values.type === "component") config.allowedComponentIds = values.allowedComponentIds;
  if (values.type === "asset" && values.allowedMimeTypes.length > 0) {
    config.allowedMimeTypes = values.allowedMimeTypes;
  }
  if (values.type === "enum" && values.enumerationId) config.enumerationId = values.enumerationId;
  if (values.type === "slug" && values.slugSourceFieldId && !values.slugTemplate.trim()) {
    config.slugSourceFieldId = values.slugSourceFieldId;
  }
  // The slug template is turned into field ids by the drawer, which knows the model.
  if (values.type === "json" && values.jsonSchema.trim()) config.jsonSchema = values.jsonSchema;
  if (values.type === "code" && values.codeLanguage) config.codeLanguage = values.codeLanguage;
  if (values.type === "asset" || (values.type === "richText" && values.allowAssetEmbeds)) {
    const rules: AssetRules = {};
    if (values.minKb !== null) rules.minBytes = Math.round(values.minKb * 1000);
    if (values.maxKb !== null) rules.maxBytes = Math.round(values.maxKb * 1000);
    if (values.minWidth !== null) rules.minWidth = values.minWidth;
    if (values.maxWidth !== null) rules.maxWidth = values.maxWidth;
    if (values.minHeight !== null) rules.minHeight = values.minHeight;
    if (values.maxHeight !== null) rules.maxHeight = values.maxHeight;
    if (values.aspectRatio.trim()) rules.aspectRatio = values.aspectRatio.trim();
    if (Object.keys(rules).length > 0) config.assetRules = rules;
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
  const placeholder = values.placeholder.trim();
  const aiInstructions = values.aiInstructions.trim();
  const deprecationReason = values.deprecationReason.trim();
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
    ...(placeholder ? { placeholder } : {}),
    ...(aiInstructions ? { aiInstructions } : {}),
    ...(values.deprecated ? { deprecated: true } : {}),
    ...(values.deprecated && deprecationReason ? { deprecationReason } : {}),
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
  json: true,
  code: true,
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
  // Slug templates (FT-04) are written by apiId and stored by field id.
  const templateText = () => {
    const template = props.field?.config?.slugTemplate;
    return template ? slugTemplateToApiIds(props.model, workspace().snapshot, template) : "";
  };
  /** Two-way references: the field is the inverse side, which stores nothing. */
  const isInverse = () => props.field?.config?.inverseOf !== undefined;
  const inverses = () => inverseSettingsOf(workspace().snapshot, props.model, props.field);
  const form = createForm<FieldFormValues>({
    defaultValues: toFormValues(props.field, isTitleField(), templateText(), inverses()),
    onSubmit: async (values) => {
      if (!values.displayName.trim()) {
        setIssues([]);
        form.setErrors({ displayName: t("common.enterAName") });
        return;
      }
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
      // Two-way references: the field's inverse fields on the models it references go with it.
      const next = withInverseFields(
        { ...snapshot, models: snapshot.models.map((m) => (m.id === model.id ? model : m)) },
        model.id,
        field,
        values.inverses,
      );
      if (values.type === "slug" && values.slugTemplate.trim()) {
        const resolved = slugTemplateFromApiIds(model, next, values.slugTemplate.trim());
        if ("problem" in resolved) return void setIssues([resolved.problem]);
        field.config = { ...field.config, slugTemplate: resolved.template };
      }
      // Migration value (FS-05): only when the field becomes required (see `fillsEntries`).
      const migration = fillsEntries() ? parseMigrationValue(values) : null;
      if (migration && "problem" in migration) return void setIssues([migration.problem]);
      const result = await edit(
        `${props.field ? t("common.update") : t("common.add")} field ${props.model.apiId}.${field.apiId}`,
        next,
        `${props.field ? t("common.updated") : t("common.added")} ${field.displayName}`,
        migration ? { migrationValues: { [field.id]: migration.value } } : undefined,
      );
      if (result === null) return;
      setIssues(result);
      if (result.length === 0) setOpen(false);
    },
  });

  /** Whether saving makes the field required for entries that exist (FS-05). */
  const fillsEntries = () =>
    form.values().required &&
    !props.field?.required &&
    props.model.kind !== "component" &&
    form.values().type !== "component" &&
    form.values().type !== "remote";

  /** The template's problem, or what it makes from the fields' names (a preview). */
  const templatePreview = (): { problem?: string; preview?: string } | null => {
    const text = form.values().slugTemplate.trim();
    if (!text) return null;
    const { snapshot } = workspace();
    const resolved = slugTemplateFromApiIds(props.model, snapshot, text);
    if ("problem" in resolved) return { problem: resolved.problem };
    const pieces = slugTemplatePieces(props.model, snapshot, resolved.template);
    if ("problem" in pieces) return { problem: pieces.problem };
    // Each placeholder by its whole path's names: `{category.slug}/{title}` → `category-slug/title`.
    const preview = renderSlugTemplate(pieces, (chain) =>
      chain.map((field) => field.displayName).join(" "),
    );
    return preview ? { preview } : null;
  };

  const onOpenChange = (next: boolean) => {
    if (next) {
      form.reset(toFormValues(props.field, isTitleField(), templateText(), inverses()));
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
        props.field ? (
          <Icon name="pencil" class="size-3.5" />
        ) : (
          (props.trigger ?? t("fieldDrawer.addField"))
        )
      }
      triggerLabel={
        props.field ? t("fieldDrawer.editField", { apiId: props.field.apiId }) : undefined
      }
      triggerVariant={props.field ? "ghost" : props.trigger ? "outline" : "solid"}
      triggerSize={props.field ? "sm" : undefined}
      triggerIconOnly={props.field !== undefined}
      triggerRef={props.triggerRef}
      wide
      title={
        props.field
          ? t("fieldDrawer.edit", { displayName: props.field.displayName })
          : t("fieldDrawer.addFieldTo", { displayName: props.model.displayName })
      }
      description={
        props.field
          ? t("fieldDrawer.fieldToChangeItsTypeDelete", { value: TYPE_LABELS[type()] })
          : picking()
            ? t("fieldDrawer.chooseWhatKindOfContentThe")
            : t("fieldDrawer.nameItThenChooseHowIt")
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
      submitLabel={props.field ? t("fieldDrawer.saveField") : t("fieldDrawer.addField")}
      submitting={form.isSubmitting()}
      submitDisabled={picking()}
    >
      <Show
        when={!picking()}
        fallback={
          <fieldset class="flex flex-col gap-5">
            <legend class="sr-only">{t("common.type")}</legend>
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
                          class="flex items-center gap-3 rounded-lg border border-line bg-surface p-2.5 text-start shadow-xs transition-colors hover:border-zinc-300 hover:bg-canvas/60 focus-visible:outline-2 focus-visible:outline-brand aria-pressed:border-brand aria-pressed:ring-1 aria-pressed:ring-brand dark:hover:border-zinc-700"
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
        <FormSection title={t("common.basics")}>
          <Show when={!props.field}>
            <div class="flex items-center gap-3 rounded-lg border border-line bg-canvas/50 px-3 py-2.5">
              <TypeChip type={type()} />
              <div class="flex min-w-0 flex-1 flex-col">
                <span class="text-[0.8125rem] font-medium">{TYPE_LABELS[type()]}</span>
                <span class="text-xs text-muted">{TYPE_META[type()].description}</span>
              </div>
              <Button size="sm" variant="ghost" onClick={() => setPicking(true)}>
                {t("fieldDrawer.changeType")}
              </Button>
            </div>
          </Show>
          <div class="grid grid-cols-2 gap-3">
            <TextField
              label={t("common.displayName")}
              error={form.errors().displayName}
              value={form.values().displayName}
              onValueChange={(value) => {
                form.setValue("displayName", value);
                if (!apiIdEdited()) form.setValue("apiId", toFieldApiId(value));
              }}
            />
            <TextField
              label={t("common.apiId")}
              value={form.values().apiId}
              onValueChange={(value) => {
                setApiIdEdited(true);
                form.setValue("apiId", value);
              }}
            />
          </div>
          <TextField
            label={t("fieldDrawer.helpText")}
            description={t("fieldDrawer.shownToEditorsUnderTheField")}
            value={form.values().description}
            onValueChange={(value) => form.setValue("description", value)}
          />
          <Show
            when={
              !["boolean", "remote", "component", "asset", "reference", "taxonomy"].includes(type())
            }
          >
            <TextField
              label={t("fieldDrawer.placeholder")}
              description={t("fieldDrawer.shownInTheEmptyInput")}
              value={form.values().placeholder}
              onValueChange={(value) => form.setValue("placeholder", value)}
            />
          </Show>
          <TextAreaField
            label={t("fieldDrawer.aiInstructions")}
            description={t("fieldDrawer.whatAiAssistTranslationAndContent")}
            rows={2}
            value={form.values().aiInstructions}
            onValueChange={(value) => form.setValue("aiInstructions", value)}
          />
          <Show when={(props.model.groups ?? []).length > 0}>
            <SelectField
              label={t("common.group")}
              description={t("fieldDrawer.whereTheFieldAppearsInThe")}
              options={[
                { value: NO_GROUP, label: t("fieldDrawer.noGroup") },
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
          <FormSection title={t("fieldDrawer.configuration")}>
            <Show when={type() === "reference" && !isInverse()}>
              <MultiSelectField
                label={t("fieldDrawer.allowedModels")}
                options={modelOptions((model) => model.kind !== "component")}
                value={form.values().allowedModelIds}
                onValueChange={(value) => form.setValue("allowedModelIds", value)}
              />
            </Show>
            <Show when={props.field}>
              {(field) => <InverseFieldNote model={props.model} field={field()} />}
            </Show>
            <Show when={type() === "richText"}>
              <MultiSelectField
                label={t("fieldDrawer.embeddableModels")}
                description={t("fieldDrawer.editorsCanEmbedEntriesOfThese")}
                placeholder={t("common.none")}
                options={modelOptions((model) => model.kind !== "component")}
                value={form.values().allowedModelIds}
                onValueChange={(value) => form.setValue("allowedModelIds", value)}
              />
              <MultiSelectField
                label={t("fieldDrawer.embeddableComponents")}
                description={t("fieldDrawer.editorsCanInsertTheseComponentsIn")}
                placeholder={t("common.none")}
                options={modelOptions((model) => model.kind === "component")}
                value={form.values().allowedComponentIds}
                onValueChange={(value) => form.setValue("allowedComponentIds", value)}
              />
              <SwitchField
                label={t("fieldDrawer.embedAssets")}
                description={t("fieldDrawer.editorsCanInsertImagesAndFiles")}
                checked={form.values().allowAssetEmbeds}
                onCheckedChange={(checked) => form.setValue("allowAssetEmbeds", checked)}
              />
            </Show>
            {/* Asset fields, and rich text fields embedding assets (docs/RICH-TEXT.md). */}
            <Show
              when={type() === "asset" || (type() === "richText" && form.values().allowAssetEmbeds)}
            >
              <MultiSelectField
                label={t("fieldDrawer.allowedFileTypes")}
                description={t("fieldDrawer.leaveEmptyToAllowAnyFile")}
                placeholder={t("fieldDrawer.anyFile")}
                options={FILE_TYPE_OPTIONS}
                value={form.values().allowedMimeTypes}
                onValueChange={(value) => form.setValue("allowedMimeTypes", value)}
              />
              {/* Asset rules (FS-03): the API refuses files that break them. */}
              <div class="grid grid-cols-2 gap-3">
                <NumberField
                  label={t("fieldDrawer.minFileSizeKb")}
                  value={form.values().minKb}
                  onValueChange={(value) => form.setValue("minKb", value)}
                />
                <NumberField
                  label={t("fieldDrawer.maxFileSizeKb")}
                  value={form.values().maxKb}
                  onValueChange={(value) => form.setValue("maxKb", value)}
                />
                <NumberField
                  label={t("fieldDrawer.minWidthPx")}
                  value={form.values().minWidth}
                  onValueChange={(value) => form.setValue("minWidth", value)}
                />
                <NumberField
                  label={t("fieldDrawer.maxWidthPx")}
                  value={form.values().maxWidth}
                  onValueChange={(value) => form.setValue("maxWidth", value)}
                />
                <NumberField
                  label={t("fieldDrawer.minHeightPx")}
                  value={form.values().minHeight}
                  onValueChange={(value) => form.setValue("minHeight", value)}
                />
                <NumberField
                  label={t("fieldDrawer.maxHeightPx")}
                  value={form.values().maxHeight}
                  onValueChange={(value) => form.setValue("maxHeight", value)}
                />
              </div>
              <TextField
                label={t("fieldDrawer.aspectRatio")}
                description={t("fieldDrawer.widthHeightLike169Dimension")}
                placeholder={t("fieldDrawer.any")}
                value={form.values().aspectRatio}
                onValueChange={(value) => form.setValue("aspectRatio", value)}
              />
            </Show>
            <Show when={type() === "json"}>
              <TextAreaField
                label={t("fieldDrawer.jsonSchema")}
                description={t("fieldDrawer.valuesMustMatchItWhenSaved")}
                rows={6}
                value={form.values().jsonSchema}
                error={
                  form.values().jsonSchema.trim()
                    ? jsonSchemaProblem(form.values().jsonSchema)
                    : undefined
                }
                onValueChange={(value) => form.setValue("jsonSchema", value)}
              />
            </Show>
            <Show when={type() === "code"}>
              <SelectField
                label={t("fieldDrawer.language")}
                description={t("fieldDrawer.highlightsTheCodeInTheEditor")}
                placeholder={t("fieldDrawer.plainText")}
                options={CODE_LANGUAGES.map((language) => ({
                  value: language,
                  label: CODE_LANGUAGE_LABELS[language] ?? t("fieldDrawer.plainText"),
                }))}
                value={form.values().codeLanguage}
                onValueChange={(value) => form.setValue("codeLanguage", value)}
              />
            </Show>
            <Show when={type() === "component"}>
              <MultiSelectField
                label={t("fieldDrawer.allowedComponents")}
                options={modelOptions((model) => model.kind === "component")}
                value={form.values().allowedComponentIds}
                onValueChange={(value) => form.setValue("allowedComponentIds", value)}
              />
            </Show>
            <Show when={type() === "enum"}>
              <SelectField
                label={t("common.enumeration")}
                options={workspace().snapshot.enumerations.map((enumeration) => ({
                  value: enumeration.id,
                  label: enumeration.displayName,
                }))}
                value={form.values().enumerationId}
                onValueChange={(value) => form.setValue("enumerationId", value)}
              />
            </Show>
            <Show when={type() === "slug"}>
              <TextField
                label={t("common.template")}
                description={t("fieldDrawer.buildTheSlugFromFieldsBy")}
                placeholder="{title}"
                value={form.values().slugTemplate}
                error={templatePreview()?.problem}
                onValueChange={(value) => form.setValue("slugTemplate", value)}
              />
              <Show when={templatePreview()?.preview}>
                {(preview) => (
                  <p class="m-0 rounded-md bg-canvas px-2.5 py-1.5 font-mono text-xs text-muted ring-1 ring-line ring-inset">
                    /{preview()}
                  </p>
                )}
              </Show>
              <Show when={!form.values().slugTemplate.trim()}>
                <SelectField
                  label={t("fieldDrawer.generateFrom")}
                  placeholder={t("fieldDrawer.typeTheSlugByHand")}
                  options={props.model.fields
                    .filter((f) => f.type === "string")
                    .map((f) => ({ value: f.id, label: f.displayName }))}
                  value={form.values().slugSourceFieldId}
                  onValueChange={(value) => form.setValue("slugSourceFieldId", value)}
                />
              </Show>
            </Show>
            <Show when={type() === "taxonomy"}>
              <SelectField
                label={t("common.taxonomy")}
                description={t("fieldDrawer.editorsTagEntriesWithThisTaxonomys")}
                placeholder={
                  (workspace().snapshot.taxonomies ?? []).length > 0
                    ? t("fieldDrawer.chooseATaxonomy")
                    : t("fieldDrawer.createATaxonomyInTheSchema")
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
                      label={t("fieldDrawer.limitToASubtree")}
                      description={t("fieldDrawer.onlyThisTermAndTheTerms")}
                      placeholder={t("fieldDrawer.anyTerm")}
                      taxonomyId={taxonomyId()}
                      locale={workspace().environment.defaultLocale}
                      value={form.values().rootTermId}
                      onChange={(value) => form.setValue("rootTermId", value)}
                    />
                    <div class="rounded-lg border border-line px-3.5 py-3">
                      <SwitchField
                        label={t("fieldDrawer.onlyLeafTerms")}
                        description={t("fieldDrawer.termsWithTermsBelowThemCant")}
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
        {/* Two-way references: an entry's reference field can show on the models it points at. */}
        <Show when={type() === "reference" && !isInverse() && props.model.kind !== "component"}>
          <TwoWaySection
            model={props.model}
            list={form.values().list}
            allowedModelIds={form.values().allowedModelIds}
            value={form.values().inverses}
            onValueChange={(value) => form.setValue("inverses", value)}
          />
        </Show>
        <FormSection title={t("common.settings")}>
          <div class="flex flex-col divide-y divide-line rounded-lg border border-line">
            {/* A remote field is fetched, not entered: it can't be required; nor an inverse field. */}
            <Show when={type() !== "remote" && !isInverse()}>
              {flag("required", t("common.required"), t("fieldDrawer.mustHaveAValueToPublish"))}
              {/* Migration value (FS-05): fills entries that exist when the field becomes required. */}
              <Show when={fillsEntries()}>
                <div class="px-3.5 py-3">
                  <TextField
                    label={t("fieldDrawer.fillExistingEntriesWith")}
                    description={t("fieldDrawer.entriesWithoutAValueGetThis", {
                      value:
                        form.values().list || ["json", "location", "richText"].includes(type())
                          ? t("fieldDrawer.writeItAsJson")
                          : "",
                    })}
                    value={form.values().migrationValue}
                    onValueChange={(value) => form.setValue("migrationValue", value)}
                  />
                </div>
              </Show>
            </Show>
            <Show when={UNIQUE_CAPABLE_TYPES[type()]}>
              {flag(
                "unique",
                t("fieldDrawer.unique"),
                t("fieldDrawer.noTwoPublishedEntriesShareA"),
              )}
            </Show>
            <Show when={!NON_LOCALIZABLE_TYPES[type()]}>
              {flag(
                "localized",
                t("fieldDrawer.localized"),
                // Components are translated one of two ways (docs/LOCALIZATION.md).
                type() === "component"
                  ? t("fieldDrawer.offTheBlocksAreSharedBy")
                  : props.model.kind === "component"
                    ? t("fieldDrawer.aValuePerLocaleWhereverThis")
                    : t("fieldDrawer.aValuePerLocale"),
              )}
            </Show>
            {/* Location fields filter by distance and area (docs/GEO.md). */}
            <Show
              when={
                (INDEXABLE_TYPES[type()] || GEO_INDEXABLE_TYPES[type()]) && type() !== "taxonomy"
              }
            >
              {flag(
                "filterable",
                t("fieldDrawer.filterable"),
                GEO_INDEXABLE_TYPES[type()]
                  ? t("fieldDrawer.canBeFilteredByDistanceOr")
                  : t("fieldDrawer.canBeFilteredAndSortedIn"),
              )}
            </Show>
            <Show when={type() === "taxonomy"}>
              <div class="px-3.5 py-3">
                <SwitchField
                  label={t("fieldDrawer.filterable")}
                  description={t("fieldDrawer.alwaysOnForTaxonomyFieldsTheir")}
                  disabled
                  checked
                  onCheckedChange={() => undefined}
                />
              </div>
            </Show>
            <Show when={SEARCHABLE_TYPES[type()]}>
              {flag(
                "searchable",
                t("fieldDrawer.searchable"),
                t("fieldDrawer.includedInFullTextSearch"),
              )}
            </Show>
            {/* Variants (docs/VARIANTS.md): models with variants mark the fields that vary. */}
            <Show when={props.model.variants && VARIANT_CAPABLE_TYPES[type()]}>
              {flag(
                "variant",
                t("fieldDrawer.variantField"),
                t("fieldDrawer.variantsOfAnEntryCanGive"),
              )}
            </Show>
            <Show when={isStegaField({ type: type() })}>
              <div class="px-3.5 py-3">
                <SwitchField
                  label={t("fieldDrawer.visualEditing")}
                  description={t("fieldDrawer.inPreviewsTheTextCarriesInvisible")}
                  checked={form.values().visualEditing}
                  onCheckedChange={(checked) => form.setValue("visualEditing", checked)}
                />
              </div>
            </Show>
            {flag("list", t("common.list"), t("fieldDrawer.holdsSeveralValues"))}
            <Show when={type() === "string"}>
              {flag("isTitle", t("fieldDrawer.titleField"), t("fieldDrawer.namesEntriesInLists"))}
            </Show>
          </div>
        </FormSection>
        {/* An inverse field has no value of its own to require. */}
        <Show when={!isInverse()}>
          <ConditionsSection
            model={props.model}
            fieldId={props.field?.id}
            showWhen={form.values().showWhen}
            requiredWhen={form.values().requiredWhen}
            onShowWhenChange={(condition) => form.setValue("showWhen", condition)}
            onRequiredWhenChange={(condition) => form.setValue("requiredWhen", condition)}
            alwaysRequired={form.values().required}
          />
        </Show>
        {/* Apps: a field app instead of the built-in editor (components/apps). */}
        <Show when={props.field}>
          {(field) => <FieldAppearance model={props.model} field={field()} />}
        </Show>
        <Show when={STRING_LIKE[type()]}>
          <FormSection title={t("fieldDrawer.validation")}>
            <div class="grid grid-cols-2 gap-3">
              <NumberField
                label={t("fieldDrawer.minLength")}
                value={form.values().minLength}
                onValueChange={(value) => form.setValue("minLength", value)}
              />
              <NumberField
                label={t("fieldDrawer.maxLength")}
                value={form.values().maxLength}
                onValueChange={(value) => form.setValue("maxLength", value)}
              />
            </div>
            <TextField
              label={t("fieldDrawer.pattern")}
              description={t("fieldDrawer.aRegularExpressionTheValueMust")}
              value={form.values().pattern}
              onValueChange={(value) => form.setValue("pattern", value)}
            />
          </FormSection>
        </Show>
        <Show when={type() === "int" || type() === "float"}>
          <FormSection title={t("fieldDrawer.validation")}>
            <div class="grid grid-cols-2 gap-3">
              <NumberField
                label={t("fieldDrawer.minimum")}
                value={form.values().min}
                onValueChange={(value) => form.setValue("min", value)}
                decimal={type() === "float"}
              />
              <NumberField
                label={t("fieldDrawer.maximum")}
                value={form.values().max}
                onValueChange={(value) => form.setValue("max", value)}
                decimal={type() === "float"}
              />
            </div>
          </FormSection>
        </Show>
        {/* A remote field stores nothing to check. */}
        <Show when={type() !== "remote"}>
          <CustomValidatorsSection
            value={form.values().customValidators}
            onChange={(value) => form.setValue("customValidators", value)}
          />
        </Show>
        {/* Deprecation (FS-08): the APIs flag it, editors see a warning. */}
        <FormSection title={t("fieldDrawer.deprecation")}>
          <div class="flex flex-col gap-3 rounded-lg border border-line px-3.5 py-3">
            <SwitchField
              label={t("common.deprecated")}
              description={t("fieldDrawer.stillWorksButGraphqlMarksIt")}
              checked={form.values().deprecated}
              onCheckedChange={(checked) => form.setValue("deprecated", checked)}
            />
            <Show when={form.values().deprecated}>
              <TextField
                label={t("fieldDrawer.reason")}
                description={t("fieldDrawer.whatToUseInsteadShownIn")}
                value={form.values().deprecationReason}
                onValueChange={(value) => form.setValue("deprecationReason", value)}
              />
            </Show>
          </div>
        </FormSection>
        <IssueList issues={issues()} />
      </Show>
    </SchemaDrawer>
  );
}
