import type { FieldDef, FieldType, ModelDef } from "@tessera-cms/core";
import type { BundleAsset, BundleEntry, BundleLocale } from "./bundle";
import { arrayOf, isRecord, stringOf } from "./guards";
import {
  copyStage,
  DEFAULT_STAGES,
  DRAFT,
  type ImportResult,
  makeBundle,
  PUBLISHED,
  type SchemaMapping,
  setValue,
} from "./importer";
import { contentfulToRichText } from "./richText";
import { type FieldOptions, SchemaBuilder } from "./schemaBuilder";
import { coerceScalar, Warnings } from "./values";

/**
 * Contentful: the JSON that `contentful space export` writes (contentTypes, editorInterfaces,
 * entries, assets, locales). Content types become models, Symbol fields with an `in` validation
 * enumerations, links references and asset fields, rich text ProseMirror documents. Entries with
 * a published version are published.
 */

interface MappedField {
  field: FieldDef;
  /** The Contentful field type, or the item type for arrays. */
  type: string;
  linkType?: string;
  /** Source value → enumeration value apiId. */
  values?: Map<string, string>;
}

interface MappedType {
  model: ModelDef;
  fields: Map<string, MappedField>;
}

const sysOf = (value: unknown): Record<string, unknown> =>
  isRecord(value) && isRecord(value.sys) ? value.sys : {};

/** The id a link (`{ sys: { type: "Link", id } }`) points at. */
const linkId = (value: unknown) => stringOf(sysOf(value).id);

function validationsOf(source: unknown): Record<string, unknown> {
  return Object.assign({}, ...arrayOf(source).filter(isRecord));
}

const PRIMITIVES: Record<string, FieldType> = {
  Symbol: "string",
  Text: "text",
  RichText: "richText",
  Integer: "int",
  Number: "float",
  Date: "datetime",
  Boolean: "boolean",
  Object: "json",
  Location: "location",
};

const WIDGET_TYPES: Record<string, FieldType> = {
  slugEditor: "slug",
  markdown: "markdown",
  urlEditor: "url",
};

function mapSchema(data: Record<string, unknown>, warnings: Warnings) {
  const builder = new SchemaBuilder();
  const widgets = new Map<string, string>();
  for (const editor of arrayOf(data.editorInterfaces)) {
    const typeId = stringOf(sysOf(sysOf(editor).contentType).id);
    if (!typeId || !isRecord(editor)) continue;
    for (const control of arrayOf(editor.controls)) {
      if (isRecord(control) && typeof control.widgetId === "string") {
        widgets.set(`${typeId}.${String(control.fieldId)}`, control.widgetId);
      }
    }
  }

  const contentTypes = arrayOf(data.contentTypes).filter(isRecord);
  const types = new Map<string, MappedType>();
  for (const contentType of contentTypes) {
    const id = stringOf(sysOf(contentType).id);
    if (!id) continue;
    const model = builder.model(id, { displayName: stringOf(contentType.name) ?? id });
    const description = stringOf(contentType.description);
    if (description) model.description = description;
    types.set(id, { model, fields: new Map() });
  }

  for (const contentType of contentTypes) {
    const typeId = stringOf(sysOf(contentType).id) ?? "";
    const mapped = types.get(typeId);
    if (!mapped) continue;
    for (const source of arrayOf(contentType.fields)) {
      if (!isRecord(source) || source.omitted === true || typeof source.id !== "string") continue;
      const isArray = source.type === "Array";
      const item = isArray && isRecord(source.items) ? source.items : source;
      const itemType = stringOf(item.type) ?? "";
      const validations = validationsOf(item.validations);
      const fieldValidations = validationsOf(source.validations);
      const options: FieldOptions = {
        displayName: stringOf(source.name) ?? source.id,
        list: isArray,
        required: source.required === true,
        localized: source.localized === true,
      };
      let type: FieldType | undefined = PRIMITIVES[itemType];
      let values: Map<string, string> | undefined;
      if (itemType === "Link") {
        if (item.linkType === "Asset") {
          type = "asset";
          const groups = arrayOf(validations.linkMimetypeGroup).filter(
            (group) => group === "image",
          );
          if (groups.length > 0) options.mimeTypes = ["image/*"];
        } else {
          type = "reference";
          const targets = arrayOf(validations.linkContentType).flatMap((target) => {
            const model = typeof target === "string" ? types.get(target)?.model : undefined;
            return model ? [model] : [];
          });
          options.targets = targets.length > 0 ? targets : "any";
        }
      } else if (itemType === "Symbol" && Array.isArray(validations.in)) {
        type = "enum";
        const built = builder.enumeration(
          `${mapped.model.apiId}${source.id.charAt(0).toUpperCase()}${source.id.slice(1)}`,
          validations.in.map((value) => ({ value: String(value) })),
        );
        options.enumeration = built.enumeration;
        values = built.values;
      } else if (itemType === "Symbol" || itemType === "Text") {
        type = WIDGET_TYPES[widgets.get(`${typeId}.${source.id}`) ?? ""] ?? type;
      }
      if (!type) {
        warnings.add(`Skipped field ${typeId}.${source.id} of unsupported type ${itemType}`);
        continue;
      }
      if (type === "richText") options.embeds = true;
      if (validations.unique === true) options.unique = true;
      const size = isRecord(validations.size) ? validations.size : undefined;
      const range = isRecord(validations.range) ? validations.range : undefined;
      const regexp = isRecord(validations.regexp) ? validations.regexp : undefined;
      const listSize =
        isArray && isRecord(fieldValidations.size) ? fieldValidations.size : undefined;
      options.validations = {
        ...(!isArray && typeof size?.min === "number" ? { minLength: size.min } : {}),
        ...(!isArray && typeof size?.max === "number" ? { maxLength: size.max } : {}),
        ...(typeof range?.min === "number" ? { min: range.min } : {}),
        ...(typeof range?.max === "number" ? { max: range.max } : {}),
        ...(typeof listSize?.min === "number" ? { minItems: listSize.min } : {}),
        ...(typeof listSize?.max === "number" ? { maxItems: listSize.max } : {}),
        ...(typeof regexp?.pattern === "string" && type === "string"
          ? {
              pattern: {
                regex: regexp.pattern,
                ...(typeof regexp.flags === "string" && regexp.flags
                  ? { flags: regexp.flags }
                  : {}),
              },
            }
          : {}),
      };
      const field = builder.field(mapped.model, source.id, type, options);
      mapped.fields.set(source.id, {
        field,
        type: itemType,
        ...(values ? { values } : {}),
      });
    }
    const display = stringOf(contentType.displayField);
    builder.title(mapped.model, display ? mapped.fields.get(display)?.field : undefined);
  }
  return { schema: builder.build(), types };
}

/** The models a Contentful export's content types map to, without the content. */
export function contentfulSchema(data: unknown): SchemaMapping {
  if (!isRecord(data)) throw new Error("A Contentful export is a JSON object");
  const warnings = new Warnings();
  return { schema: mapSchema(data, warnings).schema, warnings: warnings.list() };
}

function convertValue(mapped: MappedField, value: unknown, warnings: Warnings): unknown {
  const { field } = mapped;
  const one = (item: unknown): unknown => {
    switch (field.type) {
      case "reference":
      case "asset":
        return linkId(item);
      case "richText":
        return contentfulToRichText(item, warnings);
      case "enum": {
        const apiId = typeof item === "string" ? mapped.values?.get(item) : undefined;
        if (!apiId) warnings.add(`Dropped a value that isn't in the enumeration of ${field.apiId}`);
        return apiId;
      }
      default:
        return coerceScalar(field.type, item);
    }
  };
  if (field.list) {
    const items = arrayOf(value)
      .map(one)
      .filter((item) => item !== undefined);
    return items.length > 0 ? items : undefined;
  }
  return one(value);
}

/** Converts a `contentful space export` JSON into a bundle. */
export function importContentful(data: unknown, options: { sourceId?: string } = {}): ImportResult {
  if (!isRecord(data)) throw new Error("A Contentful export is a JSON object");
  const warnings = new Warnings();
  const { schema, types } = mapSchema(data, warnings);

  const sourceLocales = arrayOf(data.locales).filter(isRecord);
  const locales: BundleLocale[] = sourceLocales.flatMap((locale) =>
    typeof locale.code === "string"
      ? [
          {
            code: locale.code,
            displayName: stringOf(locale.name) ?? locale.code,
            fallbacks: typeof locale.fallbackCode === "string" ? [locale.fallbackCode] : [],
          },
        ]
      : [],
  );
  const defaultLocale =
    stringOf(sourceLocales.find((locale) => locale.default === true)?.code) ??
    locales[0]?.code ??
    "en-US";
  if (locales.length === 0)
    locales.push({ code: defaultLocale, displayName: defaultLocale, fallbacks: [] });

  const entries: BundleEntry[] = [];
  let spaceId: string | undefined;
  for (const source of arrayOf(data.entries)) {
    const sys = sysOf(source);
    spaceId ??= stringOf(sysOf(sys.space).id);
    const id = stringOf(sys.id);
    const typeId = stringOf(sysOf(sys.contentType).id);
    const mapped = typeId ? types.get(typeId) : undefined;
    if (!id || !mapped || !isRecord(source)) {
      warnings.add("Skipped an entry without a known content type");
      continue;
    }
    if (typeof sys.archivedVersion === "number") {
      warnings.add("Skipped an archived entry");
      continue;
    }
    const entry: BundleEntry = {
      id,
      model: mapped.model.apiId,
      ...(typeof sys.createdAt === "string" ? { createdAt: sys.createdAt } : {}),
      ...(typeof sys.updatedAt === "string" ? { updatedAt: sys.updatedAt } : {}),
      documents: { [DRAFT]: { "*": {} } },
    };
    const fields = isRecord(source.fields) ? source.fields : {};
    for (const [fieldId, byLocale] of Object.entries(fields)) {
      const field = mapped.fields.get(fieldId);
      if (!field || !isRecord(byLocale)) continue;
      // Contentful keeps a non-localized field's value under the default locale.
      const localeValues = field.field.localized
        ? Object.entries(byLocale)
        : [[defaultLocale, byLocale[defaultLocale]] as const];
      for (const [locale, value] of localeValues) {
        const converted = convertValue(field, value, warnings);
        if (converted !== undefined) setValue(entry, DRAFT, field.field, locale, converted);
      }
    }
    if (typeof sys.publishedVersion === "number") copyStage(entry, DRAFT, PUBLISHED);
    entries.push(entry);
  }

  const assets: BundleAsset[] = [];
  for (const source of arrayOf(data.assets)) {
    const id = stringOf(sysOf(source).id);
    const fields = isRecord(source) && isRecord(source.fields) ? source.fields : {};
    const files = isRecord(fields.file) ? fields.file : {};
    const file = files[defaultLocale] ?? Object.values(files)[0];
    if (!id || !isRecord(file) || typeof file.url !== "string") {
      warnings.add("Skipped an asset without a file");
      continue;
    }
    const details = isRecord(file.details) ? file.details : {};
    const image = isRecord(details.image) ? details.image : {};
    const texts = (value: unknown) =>
      Object.fromEntries(
        Object.entries(isRecord(value) ? value : {}).filter(
          (pair): pair is [string, string] => typeof pair[1] === "string" && pair[1] !== "",
        ),
      );
    assets.push({
      id,
      fileName: stringOf(file.fileName) ?? id,
      mimeType: stringOf(file.contentType) ?? "application/octet-stream",
      url: file.url.startsWith("//") ? `https:${file.url}` : file.url,
      ...(typeof details.size === "number" ? { size: details.size } : {}),
      ...(typeof image.width === "number" ? { width: image.width } : {}),
      ...(typeof image.height === "number" ? { height: image.height } : {}),
      title: texts(fields.title),
      alt: texts(fields.description),
    });
  }

  const sourceId = options.sourceId ?? spaceId ?? "space";
  return {
    bundle: makeBundle({
      source: { kind: "contentful", id: `contentful:${sourceId}` },
      schema,
      environment: { defaultLocale, locales, stages: DEFAULT_STAGES },
      entries,
      assets,
    }),
    warnings: warnings.list(),
  };
}
