import {
  type FieldDef,
  type FieldType,
  ITEM_ID_PATTERN,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import type { BundleAsset, BundleEntry, BundleLocale, DocumentData } from "./bundle";
import { arrayOf, isRecord, stringOf } from "./guards";
import {
  DEFAULT_STAGES,
  DRAFT,
  type Fetch,
  type ImportResult,
  makeBundle,
  PUBLISHED,
  type SchemaMapping,
} from "./importer";
import { bundleStageDocuments } from "./localizedDocuments";
import { slateToRichText } from "./richText";
import { type BuiltEnumeration, type FieldOptions, SchemaBuilder } from "./schemaBuilder";
import { coerceScalar, Warnings } from "./values";

/**
 * Hygraph, through its Content API with a permanent auth token that reads drafts: the schema
 * comes from GraphQL introspection (types implementing `Node` are models, other object types
 * their components, `<Type>CreateLocalizationDataInput` names the localized fields, the
 * `Locale` enum the locales), and entries are paged per model and stage with their
 * localizations. Rich text is read as its Slate AST (`raw`). Component instances keep their
 * Hygraph `id`. A localized component field comes with each localization (items per locale);
 * components with localized fields of their own are read again per locale (`locales: [de]`),
 * which gives their translated values.
 */

export interface HygraphOptions {
  /** The Content API endpoint. */
  endpoint: string;
  token?: string;
  fetch?: Fetch;
  /** Entries per request; Hygraph allows up to 100. */
  pageSize?: number;
}

/** The introspection query whose `data` `hygraphSchema` reads. */
export const INTROSPECTION_QUERY = `query Introspection {
  __schema {
    queryType { name }
    types {
      kind name
      fields { name args { name } type { ...TypeRef } }
      inputFields { name type { ...TypeRef } }
      interfaces { name }
      enumValues { name }
      possibleTypes { name }
    }
  }
}
fragment TypeRef on __Type {
  kind name ofType { kind name ofType { kind name ofType { kind name ofType { kind name } } } }
}`;

interface TypeRef {
  kind: string;
  name: string | null;
  ofType: TypeRef | null;
}
interface GqlField {
  name: string;
  type: TypeRef;
}
interface GqlType {
  kind: string;
  name: string;
  fields: GqlField[];
  inputFields: GqlField[];
  interfaces: string[];
  enumValues: string[];
  possibleTypes: string[];
}

/** Fields Hygraph adds to every model. */
const SYSTEM_FIELDS: Record<string, true> = {
  id: true,
  createdAt: true,
  updatedAt: true,
  publishedAt: true,
  createdBy: true,
  updatedBy: true,
  publishedBy: true,
  stage: true,
  locale: true,
  localizations: true,
  documentInStages: true,
  history: true,
  scheduledIn: true,
  __typename: true,
};
/** Models Hygraph defines itself. */
const SYSTEM_MODELS: Record<string, true> = {
  Asset: true,
  User: true,
  ScheduledOperation: true,
  ScheduledRelease: true,
};
const SCALARS: Record<string, FieldType> = {
  String: "string",
  ID: "string",
  Int: "int",
  Long: "int",
  Float: "float",
  Boolean: "boolean",
  Date: "date",
  DateTime: "datetime",
  Json: "json",
  RichText: "richText",
  Color: "color",
  Location: "location",
};
/** Selections that read each special type's value. */
const SELECTIONS: Record<string, string> = {
  RichText: "{ raw }",
  Color: "{ hex }",
  Location: "{ latitude longitude }",
  Asset: "{ id }",
};

function parseTypeRef(value: unknown): TypeRef {
  const record = isRecord(value) ? value : {};
  return {
    kind: stringOf(record.kind) ?? "SCALAR",
    name: stringOf(record.name) ?? null,
    ofType: isRecord(record.ofType) ? parseTypeRef(record.ofType) : null,
  };
}

/** The named type under list and non-null wrappers, whether it's a list, and whether required. */
function unwrap(ref: TypeRef): { name: string; kind: string; list: boolean; required: boolean } {
  const required = ref.kind === "NON_NULL";
  let current: TypeRef | null = ref;
  let list = false;
  while (current && (current.kind === "NON_NULL" || current.kind === "LIST")) {
    if (current.kind === "LIST") list = true;
    current = current.ofType;
  }
  return {
    name: current?.name ?? "",
    kind: current?.kind ?? "SCALAR",
    list,
    required: required && !list,
  };
}

function parseTypes(introspection: unknown): Map<string, GqlType> {
  const data =
    isRecord(introspection) && isRecord(introspection.data) ? introspection.data : introspection;
  const schema = isRecord(data) && isRecord(data.__schema) ? data.__schema : undefined;
  if (!schema) throw new Error("Pass the result of the introspection query (`__schema`)");
  const fieldsOf = (value: unknown) =>
    arrayOf(value)
      .filter(isRecord)
      .map((field) => ({ name: String(field.name), type: parseTypeRef(field.type) }));
  const names = (value: unknown) =>
    arrayOf(value).flatMap((item) =>
      isRecord(item) && typeof item.name === "string" ? [item.name] : [],
    );
  return new Map(
    arrayOf(schema.types)
      .filter(isRecord)
      .map((type) => [
        String(type.name),
        {
          kind: String(type.kind),
          name: String(type.name),
          fields: fieldsOf(type.fields),
          inputFields: fieldsOf(type.inputFields),
          interfaces: names(type.interfaces),
          enumValues: names(type.enumValues),
          possibleTypes: names(type.possibleTypes),
        },
      ]),
  );
}

interface MappedField {
  field: FieldDef;
  /** The GraphQL field name. */
  name: string;
  /** The named GraphQL type. */
  typeName: string;
  values?: Map<string, string>;
}

interface MappedType {
  model: ModelDef;
  fields: MappedField[];
}

interface HygraphSchema {
  schema: SchemaSnapshot;
  types: Map<string, MappedType>;
  gql: Map<string, GqlType>;
  locales: BundleLocale[];
}

function mapSchema(introspection: unknown, warnings: Warnings): HygraphSchema {
  const gql = parseTypes(introspection);
  const builder = new SchemaBuilder();
  const types = new Map<string, MappedType>();
  const isModel = (type: GqlType | undefined) =>
    type?.kind === "OBJECT" && type.interfaces.includes("Node") && !SYSTEM_MODELS[type.name];
  const memberTypes = (name: string): GqlType[] => {
    const type = gql.get(name);
    if (!type) return [];
    return type.kind === "UNION"
      ? type.possibleTypes.flatMap((member) => gql.get(member) ?? [])
      : [type];
  };

  // Models first, then the components their fields lead to.
  const queue: GqlType[] = [...gql.values()].filter(isModel);
  for (const type of queue) types.set(type.name, { model: builder.model(type.name), fields: [] });
  const enumerations = new Map<string, BuiltEnumeration>();
  for (let index = 0; index < queue.length; index++) {
    const type = queue[index];
    if (!type) continue;
    for (const field of type.fields) {
      const { name, kind } = unwrap(field.type);
      if (SYSTEM_FIELDS[field.name] || (kind !== "OBJECT" && kind !== "UNION")) continue;
      for (const member of memberTypes(name)) {
        if (
          isModel(member) ||
          SCALARS[member.name] ||
          SYSTEM_MODELS[member.name] ||
          types.has(member.name)
        )
          continue;
        if (
          member.name.endsWith("Connection") ||
          !member.fields.some((candidate) => candidate.name === "id")
        )
          continue;
        types.set(member.name, {
          model: builder.model(member.name, { kind: "component" }),
          fields: [],
        });
        queue.push(member);
      }
    }
  }

  for (const type of queue) {
    const mapped = types.get(type.name);
    if (!mapped) continue;
    const localizedInput = gql.get(`${type.name}CreateLocalizationDataInput`);
    const localized = new Set(localizedInput?.inputFields.map((field) => field.name) ?? []);
    for (const source of type.fields) {
      if (SYSTEM_FIELDS[source.name]) continue;
      const { name, kind, list, required } = unwrap(source.type);
      const options: FieldOptions = { list, required, localized: localized.has(source.name) };
      let fieldType: FieldType | undefined = SCALARS[name];
      let values: Map<string, string> | undefined;
      if (kind === "ENUM") {
        let built = enumerations.get(name);
        if (!built) {
          built = builder.enumeration(
            name,
            (gql.get(name)?.enumValues ?? []).map((value) => ({ value })),
          );
          enumerations.set(name, built);
        }
        fieldType = "enum";
        options.enumeration = built.enumeration;
        values = built.values;
      } else if (name === "Asset") {
        fieldType = "asset";
      } else if (kind === "OBJECT" || kind === "UNION") {
        const members = memberTypes(name);
        if (members.length > 0 && members.every(isModel)) {
          fieldType = "reference";
          options.targets = members.flatMap((member) => types.get(member.name)?.model ?? []);
        } else if (
          members.length > 0 &&
          members.every((member) => types.get(member.name)?.model.kind === "component")
        ) {
          fieldType = "component";
          options.components = members.flatMap((member) => types.get(member.name)?.model ?? []);
        }
      }
      if (fieldType === "string" && source.name === "slug") fieldType = "slug";
      if (fieldType === "richText") options.embeds = true;
      if (!fieldType) {
        warnings.add(`Skipped ${type.name}.${source.name} of type ${name}`);
        continue;
      }
      mapped.fields.push({
        field: builder.field(mapped.model, source.name, fieldType, options),
        name: source.name,
        typeName: name,
        ...(values ? { values } : {}),
      });
    }
  }
  const locales: BundleLocale[] = (gql.get("Locale")?.enumValues ?? ["en"]).map((code) => ({
    code: code.replace(/_/g, "-"),
    displayName: code,
    fallbacks: [],
  }));
  return { schema: builder.build(), types, gql, locales };
}

/** The models a Hygraph project's introspection result maps to. */
export function hygraphSchema(introspection: unknown): SchemaMapping {
  const warnings = new Warnings();
  return { schema: mapSchema(introspection, warnings).schema, warnings: warnings.list() };
}

/** Reads a Hygraph project's schema and every entry in DRAFT and PUBLISHED into a bundle. */
export async function importHygraph(options: HygraphOptions): Promise<ImportResult> {
  const fetchImpl = options.fetch ?? fetch;
  const pageSize = options.pageSize ?? 100;
  const query = async (text: string): Promise<Record<string, unknown>> => {
    const response = await fetchImpl(options.endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      },
      body: JSON.stringify({ query: text }),
    });
    const body: unknown = await response.json().catch(() => undefined);
    const errors = isRecord(body) ? arrayOf(body.errors) : [];
    if (!response.ok || errors.length > 0 || !isRecord(body) || !isRecord(body.data)) {
      const message = errors
        .map((error) => (isRecord(error) ? String(error.message) : ""))
        .join("; ");
      throw new Error(`Hygraph answered ${response.status}${message ? `: ${message}` : ""}`);
    }
    return body.data;
  };

  const warnings = new Warnings();
  const { schema, types, gql, locales } = mapSchema(
    { data: await query(INTROSPECTION_QUERY) },
    warnings,
  );
  const defaultLocale = locales[0]?.code ?? "en";
  const localeEnum = new Map(
    locales.map((locale, index) => [
      locale.code,
      gql.get("Locale")?.enumValues[index] ?? locale.code,
    ]),
  );

  /** The selection that reads a type's fields, components to `depth` levels. */
  const selection = (fields: MappedField[], depth: number): string =>
    fields
      .map(({ name, typeName, field }) => {
        if (SELECTIONS[typeName]) return `${name} ${SELECTIONS[typeName]}`;
        if (field.type === "reference") {
          const members =
            gql.get(typeName)?.kind === "UNION"
              ? (gql.get(typeName)?.possibleTypes ?? [])
              : [typeName];
          return `${name} { __typename ${members.map((member) => `... on ${member} { id }`).join(" ")} }`;
        }
        if (field.type === "component") {
          if (depth <= 0) return "";
          const members =
            gql.get(typeName)?.kind === "UNION"
              ? (gql.get(typeName)?.possibleTypes ?? [])
              : [typeName];
          return `${name} { __typename ${members
            .map(
              (member) =>
                `... on ${member} { ${`id ${selection(types.get(member)?.fields ?? [], depth - 1)}`.trim()} }`,
            )
            .join(" ")} }`;
        }
        return name;
      })
      .filter(Boolean)
      .join(" ");

  const convert = (mapped: MappedType, row: Record<string, unknown>, localizedOnly?: boolean) => {
    const data: Record<string, unknown> = {};
    for (const { field, name, values } of mapped.fields) {
      if (localizedOnly !== undefined && field.localized !== localizedOnly) continue;
      const value = row[name];
      if (value === null || value === undefined) continue;
      const one = (item: unknown): unknown => {
        switch (field.type) {
          case "reference":
          case "asset":
            return isRecord(item) ? stringOf(item.id) : undefined;
          case "richText":
            return isRecord(item) ? slateToRichText(item.raw, warnings) : undefined;
          case "color":
            return isRecord(item) ? coerceScalar("color", item.hex) : undefined;
          case "location":
            return coerceScalar("location", item);
          case "enum":
            return typeof item === "string" ? values?.get(item) : undefined;
          case "component": {
            const component = isRecord(item) ? types.get(String(item.__typename)) : undefined;
            if (!component || !isRecord(item)) return undefined;
            // The instance's id keeps a shared item's translations together.
            const id = typeof item.id === "string" && ITEM_ID_PATTERN.test(item.id) ? item.id : "";
            return {
              ...(id ? { id } : {}),
              component: component.model.apiId,
              data: convert(component, item),
            };
          }
          default:
            return coerceScalar(field.type, item);
        }
      };
      const converted = field.list
        ? arrayOf(value)
            .map(one)
            .filter((item) => item !== undefined)
        : one(value);
      if (converted !== undefined && !(Array.isArray(converted) && converted.length === 0)) {
        data[field.apiId] = converted;
      }
    }
    return data;
  };

  /** Whether a shared component field reaches localized fields through its components. */
  const translatedInside = (field: FieldDef, seen: Set<string>): boolean =>
    field.type === "component" &&
    !field.localized &&
    (field.config?.allowedComponentIds ?? []).some((id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      const component = schema.models.find((model) => model.id === id);
      return (
        component?.fields.some((inner) => inner.localized || translatedInside(inner, seen)) ?? false
      );
    });

  const queryType = gql.get("Query");
  const entries = new Map<string, BundleEntry>();
  for (const [typeName, mapped] of types) {
    if (mapped.model.kind === "component") continue;
    const root = queryType?.fields.find((field) => {
      const target = unwrap(field.type);
      return target.list && target.name === typeName;
    });
    if (!root) {
      warnings.add(`Skipped ${typeName}: the API has no list query for it`);
      continue;
    }
    const neutralFields = mapped.fields.filter(({ field }) => !field.localized);
    const localizedFields = mapped.fields.filter(({ field }) => field.localized);
    const localizations =
      localizedFields.length > 0
        ? `localizations(includeCurrent: true) { locale ${selection(localizedFields, 3)} }`
        : "";
    const translated = neutralFields.filter(({ field }) => translatedInside(field, new Set()));
    /** Pages through the model in a stage and locale, reading `fields`. */
    const pages = async function* (stage: string, locale: string, fields: string) {
      for (let skip = 0; ; skip += pageSize) {
        const data = await query(
          `{ items: ${root.name}(stage: ${stage}, first: ${pageSize}, skip: ${skip}, locales: [${localeEnum.get(locale)}]) { id ${fields} } }`,
        );
        const items = arrayOf(data.items).filter(isRecord);
        yield items;
        if (items.length < pageSize) break;
      }
    };
    for (const stage of [DRAFT, PUBLISHED]) {
      // Shared components with translated fields, as each other locale reads them: entry → row.
      const otherLocales = new Map<string, Map<string, Record<string, unknown>>>();
      if (translated.length > 0) {
        for (const { code } of locales.filter((locale) => locale.code !== defaultLocale)) {
          const rows = new Map<string, Record<string, unknown>>();
          for await (const items of pages(stage, code, selection(translated, 3))) {
            for (const item of items) if (typeof item.id === "string") rows.set(item.id, item);
          }
          otherLocales.set(code, rows);
        }
      }
      for await (const items of pages(
        stage,
        defaultLocale,
        `createdAt updatedAt ${selection(neutralFields, 3)} ${localizations}`,
      )) {
        for (const item of items) {
          if (typeof item.id !== "string") continue;
          let entry = entries.get(item.id);
          if (!entry) {
            entry = {
              id: item.id,
              model: mapped.model.apiId,
              ...(typeof item.createdAt === "string" ? { createdAt: item.createdAt } : {}),
              ...(typeof item.updatedAt === "string" ? { updatedAt: item.updatedAt } : {}),
              documents: {},
            };
            entries.set(item.id, entry);
          }
          // Each locale's view of the entry; the bundle keeps what they share once.
          const views: Record<string, DocumentData> = {
            [defaultLocale]: convert(mapped, item, false),
          };
          for (const localization of arrayOf(item.localizations).filter(isRecord)) {
            const locale = String(localization.locale).replace(/_/g, "-");
            views[locale] = { ...views[locale], ...convert(mapped, localization, true) };
          }
          for (const [locale, rows] of otherLocales) {
            const row = rows.get(item.id);
            if (row) views[locale] = { ...views[locale], ...convert(mapped, row, false) };
          }
          entry.documents[stage] = bundleStageDocuments(
            schema,
            mapped.model,
            views,
            defaultLocale,
            item.id,
          );
        }
      }
    }
  }

  const assets: BundleAsset[] = [];
  for (let skip = 0; ; skip += pageSize) {
    const data = await query(
      `{ items: assets(stage: DRAFT, first: ${pageSize}, skip: ${skip}) { id fileName mimeType size width height url } }`,
    );
    const items = arrayOf(data.items).filter(isRecord);
    for (const item of items) {
      if (typeof item.id !== "string" || typeof item.url !== "string") continue;
      assets.push({
        id: item.id,
        fileName: stringOf(item.fileName) ?? item.id,
        mimeType: stringOf(item.mimeType) ?? "application/octet-stream",
        url: item.url,
        ...(typeof item.size === "number" ? { size: item.size } : {}),
        ...(typeof item.width === "number" ? { width: item.width } : {}),
        ...(typeof item.height === "number" ? { height: item.height } : {}),
        alt: {},
        title: {},
      });
    }
    if (items.length < pageSize) break;
  }

  return {
    bundle: makeBundle({
      source: { kind: "hygraph", id: `hygraph:${options.endpoint}` },
      schema,
      environment: { defaultLocale, locales, stages: DEFAULT_STAGES },
      entries: [...entries.values()],
      assets,
    }),
    warnings: warnings.list(),
  };
}
