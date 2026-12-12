import {
  API_ID_PATTERN,
  type EnumerationDef,
  type FieldDef,
  type FieldType,
  INDEXABLE_TYPES,
  type ModelDef,
  type ModelKind,
  NON_LOCALIZABLE_TYPES,
  newId,
  pluralize,
  RESERVED_FIELD_API_IDS,
  RESERVED_MODEL_API_IDS,
  type SchemaSnapshot,
  SEARCHABLE_TYPES,
  slugify,
  toFieldApiId,
  toModelApiId,
  UNIQUE_CAPABLE_TYPES,
} from "@tessera-cms/core";

/** At most this many filterable fields per model, as the schema allows. */
const MAX_FILTERABLE = 64;

/** Field options an importer may set; flags a type can't have are dropped, not reported. */
export interface FieldOptions {
  displayName?: string;
  description?: string;
  list?: boolean;
  required?: boolean;
  unique?: boolean;
  localized?: boolean;
  filterable?: boolean;
  searchable?: boolean;
  validations?: FieldDef["validations"];
  /** Reference fields: target models, or "any" for every model that isn't a component. */
  targets?: readonly ModelDef[] | "any";
  /** Component fields: allowed components. */
  components?: readonly ModelDef[];
  enumeration?: EnumerationDef;
  /** Rich text fields: let documents embed entries of any model. */
  embeds?: boolean;
  slugSource?: FieldDef;
  mimeTypes?: string[];
}

/** An enumeration and the apiId each source value got. */
export interface BuiltEnumeration {
  enumeration: EnumerationDef;
  /** Source value → value apiId. */
  values: Map<string, string>;
}

/**
 * Builds a valid schema from another CMS's model: turns source names into apiIds that match
 * Tessera's rules (pattern, reserved names, uniqueness), gives every element a new stable id and
 * keeps flags to what each type allows. References to "any model" resolve when it's built.
 */
export class SchemaBuilder {
  readonly models: ModelDef[] = [];
  readonly enumerations: EnumerationDef[] = [];
  private readonly typeNames = new Set<string>();
  private readonly anyTargets = new Set<FieldDef>();

  /** A model apiId (PascalCase) for a source name, unique among type names. */
  private typeName(name: string, fallback: string): string {
    let base = API_ID_PATTERN.test(name) && /^[A-Z]/.test(name) ? name : toModelApiId(name);
    if (!base) base = fallback;
    if (!/^[A-Za-z]/.test(base)) base = `${fallback}${base}`;
    base = base.slice(0, 56);
    if (RESERVED_MODEL_API_IDS.includes(base)) base = `${base}${fallback}`;
    let candidate = base;
    for (let index = 2; this.typeNames.has(candidate); index++) candidate = `${base}${index}`;
    this.typeNames.add(candidate);
    return candidate;
  }

  model(name: string, options: { kind?: ModelKind; displayName?: string } = {}): ModelDef {
    const kind = options.kind ?? "model";
    const apiId = this.typeName(name, kind === "component" ? "Component" : "Model");
    let pluralApiId = pluralize(apiId);
    for (let index = 2; this.typeNames.has(pluralApiId); index++) {
      pluralApiId = `${pluralize(apiId)}${index}`;
    }
    this.typeNames.add(pluralApiId);
    const model: ModelDef = {
      id: newId("mdl"),
      apiId,
      pluralApiId,
      displayName: options.displayName?.trim() || name,
      kind,
      fields: [],
    };
    this.models.push(model);
    return model;
  }

  /** A field apiId (camelCase) for a source name, unique in the model and not reserved. */
  private fieldApiId(model: ModelDef, name: string): string {
    let base = API_ID_PATTERN.test(name) ? name : toFieldApiId(name);
    if (!base) base = "field";
    if (!/^[A-Za-z]/.test(base)) base = `f${base}`;
    base = base.slice(0, 56);
    if (RESERVED_FIELD_API_IDS.includes(base)) {
      base = `source${base.charAt(0).toUpperCase()}${base.slice(1)}`;
    }
    let candidate = base;
    for (let index = 2; model.fields.some((field) => field.apiId === candidate); index++) {
      candidate = `${base}${index}`;
    }
    return candidate;
  }

  field(model: ModelDef, name: string, type: FieldType, options: FieldOptions = {}): FieldDef {
    const list = options.list ?? false;
    const unique = (options.unique ?? false) && !list && UNIQUE_CAPABLE_TYPES[type] === true;
    const filterableCount = model.fields.filter((field) => field.filterable).length;
    const filterable =
      (unique || (options.filterable ?? false)) &&
      INDEXABLE_TYPES[type] === true &&
      filterableCount < MAX_FILTERABLE;
    const config: NonNullable<FieldDef["config"]> = {};
    if (type === "reference" && options.targets !== "any") {
      config.allowedModelIds = (options.targets ?? []).map((target) => target.id);
    }
    if (type === "component") {
      config.allowedComponentIds = (options.components ?? []).map((component) => component.id);
    }
    if (type === "enum" && options.enumeration) config.enumerationId = options.enumeration.id;
    if (type === "slug" && options.slugSource?.type === "string") {
      config.slugSourceFieldId = options.slugSource.id;
    }
    if (type === "asset" && options.mimeTypes?.length) config.allowedMimeTypes = options.mimeTypes;
    const field: FieldDef = {
      id: newId("fld"),
      apiId: this.fieldApiId(model, name),
      displayName: options.displayName?.trim() || name,
      ...(options.description ? { description: options.description } : {}),
      type,
      list,
      required: options.required ?? false,
      unique: unique && filterable,
      localized: (options.localized ?? false) && NON_LOCALIZABLE_TYPES[type] !== true,
      visibility: "readWrite",
      filterable,
      searchable:
        (options.searchable ?? SEARCHABLE_TYPES[type] === true) && !!SEARCHABLE_TYPES[type],
      ...(options.validations && Object.keys(options.validations).length > 0
        ? { validations: options.validations }
        : {}),
      ...(Object.keys(config).length > 0 ? { config } : {}),
    };
    if (
      (type === "reference" && options.targets === "any") ||
      (type === "richText" && options.embeds)
    ) {
      this.anyTargets.add(field);
    }
    model.fields.push(field);
    return field;
  }

  /** An enumeration of `values` (source strings), with apiIds made valid and unique. */
  enumeration(
    name: string,
    values: readonly { value: string; label?: string }[],
  ): BuiltEnumeration {
    const apiId = this.typeName(name, "Enum");
    const enumeration: EnumerationDef = {
      id: newId("enm"),
      apiId,
      displayName: name,
      values: [],
    };
    const mapped = new Map<string, string>();
    for (const { value, label } of values) {
      if (mapped.has(value)) continue;
      let base = API_ID_PATTERN.test(value) ? value : slugify(value).replace(/-/g, "_") || "value";
      if (!/^[A-Za-z]/.test(base)) base = `v_${base}`;
      base = base.slice(0, 60);
      let candidate = base;
      for (let index = 2; enumeration.values.some((v) => v.apiId === candidate); index++) {
        candidate = `${base}_${index}`;
      }
      enumeration.values.push({ id: newId("val"), apiId: candidate, displayName: label ?? value });
      mapped.set(value, candidate);
    }
    if (enumeration.values.length === 0) {
      enumeration.values.push({ id: newId("val"), apiId: "none", displayName: "None" });
    }
    this.enumerations.push(enumeration);
    return { enumeration, values: mapped };
  }

  /** Sets the model's title field to `field` when it is a single string. */
  title(model: ModelDef, field: FieldDef | undefined): void {
    if (field?.type === "string" && !field.list) model.titleFieldId = field.id;
  }

  /**
   * The schema. References to "any model" get every model that isn't a component; rich text
   * fields that embed entries the same. Models without a title get their first `title`, `name`
   * or string field as one.
   */
  build(): SchemaSnapshot {
    const entryModels = this.models.filter((model) => model.kind !== "component");
    for (const field of this.anyTargets) {
      field.config = { ...field.config, allowedModelIds: entryModels.map((model) => model.id) };
    }
    for (const model of this.models) {
      if (model.titleFieldId || model.kind === "component") continue;
      const strings = model.fields.filter((field) => field.type === "string" && !field.list);
      const title =
        strings.find((field) => /^(title|name|headline|label)$/i.test(field.apiId)) ?? strings[0];
      if (title) model.titleFieldId = title.id;
    }
    return { models: this.models, enumerations: this.enumerations };
  }
}
