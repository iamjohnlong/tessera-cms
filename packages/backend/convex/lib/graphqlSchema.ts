import {
  type ApiData,
  type FieldDef,
  type FieldType,
  INDEXABLE_TYPES,
  isComponentValue,
  type ModelDef,
  parseRichText,
  type RichTextNode,
  richTextEmbeds,
  richTextToHtml,
  richTextToMarkdown,
  richTextToPlainText,
  type SchemaSnapshot,
} from "@tessera/core";
import {
  GraphQLBoolean,
  GraphQLEnumType,
  type GraphQLEnumValueConfigMap,
  GraphQLError,
  type GraphQLFieldConfig,
  type GraphQLFieldConfigMap,
  GraphQLFloat,
  GraphQLID,
  type GraphQLInputFieldConfigMap,
  GraphQLInputObjectType,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  type GraphQLNullableInputType,
  type GraphQLNullableOutputType,
  GraphQLObjectType,
  type GraphQLOutputType,
  GraphQLScalarType,
  GraphQLSchema,
  GraphQLString,
  GraphQLUnionType,
  Kind,
  valueFromASTUntyped,
} from "graphql";
import type { Doc } from "../_generated/dataModel";
import type { QueryCtx } from "../_generated/server";
import {
  ContentQueryError,
  type FilterKey,
  type FilterOp,
  findEntries,
  loadView,
  type QueryScope,
  type Where,
} from "./contentQuery";
import type { EntryView } from "./entryView";

/**
 * The GraphQL Content API of one environment, generated from its schema snapshot. Types use the
 * models' apiIds; every list and single-entry query takes `stage` and `locales`. Field values
 * resolve inside one Convex query, so a request reads one consistent snapshot.
 */

export interface GraphQLContext {
  ctx: QueryCtx;
  snapshot: SchemaSnapshot;
  environment: Doc<"environments">;
  /** Stages the API token may read. */
  stages: readonly string[];
  /** The stage read when a query doesn't name one (preview tokens: DRAFT). */
  defaultStage?: string;
  views: QueryScope["views"];
}

/** What a model or component type resolves its fields from. */
interface Source {
  typeName: string;
  data: ApiData;
  scope: QueryScope;
  view?: EntryView;
}

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);
/** GraphQL names can't contain "-": locale `pt-BR` is the enum value `pt_BR`. */
const localeName = (code: string) => code.replace(/-/g, "_");

const DateScalar = new GraphQLScalarType<string, string>({
  name: "Date",
  description: "A calendar date, YYYY-MM-DD.",
  coerceOutputValue: (value) => String(value),
  coerceInputValue: (value) => {
    if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
      throw new GraphQLError("Date must be a YYYY-MM-DD string");
    }
    return value;
  },
  coerceInputLiteral: (node) => {
    if (node.kind !== Kind.STRING || !/^\d{4}-\d{2}-\d{2}$/.test(node.value)) {
      throw new GraphQLError("Date must be a YYYY-MM-DD string");
    }
    return node.value;
  },
});

const DateTimeScalar = new GraphQLScalarType<string, string>({
  name: "DateTime",
  description: "An ISO 8601 date and time in UTC.",
  coerceOutputValue: (value) =>
    typeof value === "number" ? new Date(value).toISOString() : String(value),
  coerceInputValue: (value) => {
    if (typeof value !== "string" || Number.isNaN(Date.parse(value))) {
      throw new GraphQLError("DateTime must be an ISO 8601 string");
    }
    return new Date(value).toISOString();
  },
  coerceInputLiteral: (node) => {
    if (node.kind !== Kind.STRING || Number.isNaN(Date.parse(node.value))) {
      throw new GraphQLError("DateTime must be an ISO 8601 string");
    }
    return new Date(node.value).toISOString();
  },
});

const JsonScalar = new GraphQLScalarType<unknown, unknown>({
  name: "Json",
  description: "Any JSON value.",
  coerceOutputValue: (value) => value,
  coerceInputValue: (value) => value,
  coerceInputLiteral: (node) => valueFromASTUntyped(node),
});

const LocationType = new GraphQLObjectType<{ lat: number; lng: number }>({
  name: "Location",
  fields: {
    latitude: { type: new GraphQLNonNull(GraphQLFloat), resolve: (value) => value.lat },
    longitude: { type: new GraphQLNonNull(GraphQLFloat), resolve: (value) => value.lng },
  },
});

/** A rich text value as its resolvers see it: the parsed document and where it was read. */
interface RichTextSource {
  document: RichTextNode;
  scope: QueryScope;
}

const richTextFields = (): GraphQLFieldConfigMap<RichTextSource, GraphQLContext> => ({
  json: {
    type: new GraphQLNonNull(JsonScalar),
    description: "The document as ProseMirror JSON.",
    resolve: (value) => value.document,
  },
  html: {
    type: new GraphQLNonNull(GraphQLString),
    description: "HTML. Embedded entries are left out; render them from `json` and `references`.",
    resolve: (value) => richTextToHtml(value.document),
  },
  markdown: {
    type: new GraphQLNonNull(GraphQLString),
    description: "Markdown with GitHub tables. Embedded entries are left out.",
    resolve: (value) => richTextToMarkdown(value.document),
  },
  text: {
    type: new GraphQLNonNull(GraphQLString),
    description: "Plain text, blocks separated by blank lines.",
    resolve: (value) => richTextToPlainText(value.document),
  },
});

/** Rich text of fields that don't embed entries. */
const RichTextType = new GraphQLObjectType<RichTextSource, GraphQLContext>({
  name: "RichText",
  fields: richTextFields,
});

const SCALARS: Partial<Record<FieldType, GraphQLScalarType>> = {
  string: GraphQLString,
  text: GraphQLString,
  markdown: GraphQLString,
  slug: GraphQLString,
  email: GraphQLString,
  url: GraphQLString,
  color: GraphQLString,
  int: GraphQLInt,
  float: GraphQLFloat,
  boolean: GraphQLBoolean,
  date: DateScalar,
  datetime: DateTimeScalar,
  json: JsonScalar,
};

/** Filters each filterable type offers, besides `<field>` itself (equality). */
const COMPARABLE: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
  int: true,
  float: true,
  date: true,
  datetime: true,
};
const TEXTUAL: Partial<Record<FieldType, true>> = {
  string: true,
  slug: true,
  email: true,
  url: true,
};

function toGraphQLError(error: unknown): GraphQLError {
  if (error instanceof ContentQueryError) {
    return new GraphQLError(error.message, { extensions: { code: error.code } });
  }
  return error instanceof GraphQLError ? error : new GraphQLError(String(error));
}

export function buildContentSchema(
  environment: Doc<"environments">,
  snapshot: SchemaSnapshot,
): GraphQLSchema {
  const stageEnum = new GraphQLEnumType({
    name: "Stage",
    values: Object.fromEntries(
      environment.stages.map((stage) => [
        stage.apiId,
        { value: stage.apiId, description: stage.displayName },
      ]),
    ),
  });
  const localeEnum = new GraphQLEnumType({
    name: "Locale",
    values: Object.fromEntries(
      environment.locales.map((locale) => [
        localeName(locale.code),
        { value: locale.code, description: locale.displayName },
      ]),
    ),
  });
  const enumTypes = new Map(
    snapshot.enumerations.map((enumeration) => [
      enumeration.id,
      new GraphQLEnumType({
        name: enumeration.apiId,
        values: Object.fromEntries(
          enumeration.values.map((value) => [
            value.apiId,
            { value: value.apiId, description: value.displayName },
          ]),
        ) satisfies GraphQLEnumValueConfigMap,
      }),
    ]),
  );
  const objectTypes = new Map<string, GraphQLObjectType<Source, GraphQLContext>>();
  const unionTypes = new Map<string, GraphQLUnionType>();

  /** One type, or a union named after the field when several models are allowed. */
  const targetType = (owner: ModelDef, field: FieldDef, modelIds: readonly string[]) => {
    const targets = modelIds.flatMap((id) => {
      const type = objectTypes.get(id);
      return type ? [type] : [];
    });
    if (targets.length === 1 && targets[0]) return targets[0];
    const name = `${owner.apiId}${field.apiId.charAt(0).toUpperCase()}${field.apiId.slice(1)}Union`;
    let union = unionTypes.get(name);
    if (!union) {
      union = new GraphQLUnionType({
        name,
        types: () => targets,
        resolveType: (source: Source) => source.typeName,
      });
      unionTypes.set(name, union);
    }
    return union;
  };

  const richTextTypes = new Map<string, GraphQLObjectType<RichTextSource, GraphQLContext>>();

  /**
   * `RichText`, or for a field that embeds entries a type of its own named after the field,
   * with `references`: the embedded entries, resolved in the stage and locales being read.
   */
  const richTextType = (owner: ModelDef, field: FieldDef) => {
    const allowed = field.config?.allowedModelIds ?? [];
    if (allowed.length === 0) return RichTextType;
    const name = `${owner.apiId}${field.apiId.charAt(0).toUpperCase()}${field.apiId.slice(1)}RichText`;
    let type = richTextTypes.get(name);
    if (!type) {
      type = new GraphQLObjectType<RichTextSource, GraphQLContext>({
        name,
        fields: () => ({
          ...richTextFields(),
          references: {
            type: nonNull(new GraphQLList(nonNull(targetType(owner, field, allowed)))),
            description:
              "The entries the text embeds, in document order. Ones missing from this stage are left out.",
            resolve: async (value) => {
              const views = await Promise.all(
                richTextEmbeds(value.document).map((id) => loadView(value.scope, id)),
              );
              return views.flatMap((view) => (view ? [toSource(view, value.scope)] : []));
            },
          },
        }),
      });
      richTextTypes.set(name, type);
    }
    return type;
  };

  const outputType = (owner: ModelDef, field: FieldDef): GraphQLOutputType => {
    let base: GraphQLNullableOutputType;
    switch (field.type) {
      case "enum":
        base = enumTypes.get(field.config?.enumerationId ?? "") ?? GraphQLString;
        break;
      case "location":
        base = LocationType;
        break;
      case "richText":
        base = richTextType(owner, field);
        break;
      case "reference":
        base = targetType(owner, field, field.config?.allowedModelIds ?? []);
        break;
      case "component":
        base = targetType(owner, field, field.config?.allowedComponentIds ?? []);
        break;
      default:
        base = SCALARS[field.type] ?? JsonScalar;
    }
    // Drafts may lack required values, so user fields are nullable; list items never are.
    return field.list ? new GraphQLList(new GraphQLNonNull(base)) : base;
  };

  const resolveItem = async (field: FieldDef, item: unknown, source: Source): Promise<unknown> => {
    if (field.type === "reference") {
      if (typeof item !== "string") return null;
      const view = await loadView(source.scope, item);
      if (!view) return null;
      return {
        typeName: view.modelApiId,
        data: view.data,
        scope: source.scope,
        view,
      } satisfies Source;
    }
    if (field.type === "component") {
      if (!isComponentValue(item)) return null;
      return {
        typeName: item.component,
        data: item.data as ApiData,
        scope: source.scope,
      } satisfies Source;
    }
    if (field.type === "richText") {
      const parsed = parseRichText(item, { embeds: true });
      return "document" in parsed
        ? ({ document: parsed.document, scope: source.scope } satisfies RichTextSource)
        : null;
    }
    return item;
  };

  const userField = (
    owner: ModelDef,
    field: FieldDef,
  ): GraphQLFieldConfig<Source, GraphQLContext> => ({
    type: outputType(owner, field),
    ...(field.description ? { description: field.description } : {}),
    resolve: async (source) => {
      const value = source.data[field.apiId];
      if (value === undefined || value === null) return field.list ? [] : null;
      if (field.list && Array.isArray(value)) {
        const items = await Promise.all(value.map((item) => resolveItem(field, item, source)));
        return items.filter((item) => item !== null);
      }
      return await resolveItem(field, value, source);
    },
  });

  const nonNull = <T extends GraphQLNullableOutputType>(type: T) => new GraphQLNonNull(type);
  const viewOf = (source: Source): EntryView => {
    if (!source.view) throw new GraphQLError("Not an entry");
    return source.view;
  };

  for (const model of snapshot.models) {
    objectTypes.set(
      model.id,
      new GraphQLObjectType<Source, GraphQLContext>({
        name: model.apiId,
        ...(model.description ? { description: model.description } : {}),
        fields: () => {
          const fields: GraphQLFieldConfigMap<Source, GraphQLContext> = {};
          if (model.kind !== "component") {
            fields.id = { type: nonNull(GraphQLID), resolve: (s) => viewOf(s).id };
            fields.createdAt = {
              type: nonNull(DateTimeScalar),
              resolve: (s) => viewOf(s).createdAt,
            };
            fields.updatedAt = {
              type: nonNull(DateTimeScalar),
              resolve: (s) => viewOf(s).updatedAt,
            };
            fields.publishedAt = { type: DateTimeScalar, resolve: (s) => viewOf(s).publishedAt };
            fields.stage = { type: nonNull(stageEnum), resolve: (s) => viewOf(s).stage };
            fields.locale = { type: nonNull(localeEnum), resolve: (s) => viewOf(s).locale };
            fields.localizations = {
              type: nonNull(new GraphQLList(nonNull(localeEnum))),
              resolve: (s) => viewOf(s).localizations,
            };
            fields.documentInStages = {
              type: nonNull(new GraphQLList(nonNull(stageEnum))),
              resolve: (s) => viewOf(s).documentInStages,
            };
          }
          for (const field of model.fields) fields[field.apiId] = userField(model, field);
          return fields;
        },
      }),
    );
  }

  const scopeArgs = {
    stage: {
      type: stageEnum,
      description:
        "Defaults to the token's default stage: DRAFT for preview tokens, else PUBLISHED.",
    },
    locales: {
      type: new GraphQLList(new GraphQLNonNull(localeEnum)),
      description:
        "Locales to read, in fallback order. Defaults to the default locale and its fallbacks.",
    },
  };

  const scopeOf = (
    context: GraphQLContext,
    args: { stage?: string | null; locales?: string[] | null },
  ): QueryScope => {
    const stage =
      args.stage ??
      context.defaultStage ??
      (context.environment.stages.some((s) => s.apiId === "PUBLISHED") ? "PUBLISHED" : "DRAFT");
    if (!context.stages.includes(stage)) {
      throw new GraphQLError(`This token can't read the ${stage} stage`, {
        extensions: { code: "FORBIDDEN" },
      });
    }
    const chain =
      args.locales && args.locales.length > 0
        ? args.locales
        : [
            context.environment.defaultLocale,
            ...(context.environment.locales.find(
              (l) => l.code === context.environment.defaultLocale,
            )?.fallbacks ?? []),
          ];
    return {
      ctx: context.ctx,
      snapshot: context.snapshot,
      environment: context.environment,
      stage,
      chain,
      views: context.views,
    };
  };

  const toSource = (view: EntryView, scope: QueryScope): Source => ({
    typeName: view.modelApiId,
    data: view.data,
    scope,
    view,
  });

  const queryFields: GraphQLFieldConfigMap<unknown, GraphQLContext> = {};
  for (const model of snapshot.models) {
    if (model.kind === "component") continue;
    const type = objectTypes.get(model.id);
    if (!type) continue;
    const { keys, whereInput, uniqueInput, orderByEnum } = filterTypes(model);

    if (model.kind === "singleton") {
      queryFields[lowerFirst(model.apiId)] = {
        type,
        args: scopeArgs,
        resolve: async (_root, args, context) => {
          const scope = scopeOf(context, args);
          try {
            const [view] = await findEntries(scope, model, keys, { first: 1 });
            return view ? toSource(view, scope) : null;
          } catch (error) {
            throw toGraphQLError(error);
          }
        },
      };
      continue;
    }
    queryFields[lowerFirst(model.apiId)] = {
      type,
      args: { where: { type: new GraphQLNonNull(uniqueInput) }, ...scopeArgs },
      resolve: async (_root, args, context) => {
        const scope = scopeOf(context, args);
        const where: Where = args.where;
        if (Object.values(where).every((value) => value === undefined || value === null)) {
          throw new GraphQLError(`Give one unique field of ${model.apiId} in where`);
        }
        try {
          const [view] = await findEntries(scope, model, keys, { where, first: 1 });
          return view ? toSource(view, scope) : null;
        } catch (error) {
          throw toGraphQLError(error);
        }
      },
    };
    queryFields[lowerFirst(model.pluralApiId)] = {
      type: nonNull(new GraphQLList(nonNull(type))),
      args: {
        where: { type: whereInput },
        orderBy: { type: orderByEnum, description: "Defaults to updatedAt_DESC." },
        first: { type: GraphQLInt, description: "Page size: 25 by default, at most 100." },
        skip: { type: GraphQLInt },
        ...scopeArgs,
      },
      resolve: async (_root, args, context) => {
        const scope = scopeOf(context, args);
        try {
          const views = await findEntries(scope, model, keys, args);
          return views.map((view) => toSource(view, scope));
        } catch (error) {
          throw toGraphQLError(error);
        }
      },
    };
  }

  /** Where, unique-where and order-by inputs of a model, plus how each where key filters. */
  function filterTypes(model: ModelDef) {
    const keys = new Map<string, FilterKey>();
    const whereFields: GraphQLInputFieldConfigMap = {};
    const uniqueFields: GraphQLInputFieldConfigMap = {};
    const orderValues: GraphQLEnumValueConfigMap = {};

    const add = (
      name: string,
      type: GraphQLNullableInputType | GraphQLList<GraphQLNonNull<GraphQLNullableInputType>>,
      target: FilterKey["target"],
      op: FilterOp,
    ) => {
      whereFields[name] = { type };
      keys.set(name, { target, op });
    };
    const list = (type: GraphQLNullableInputType) => new GraphQLList(new GraphQLNonNull(type));

    add("id", GraphQLID, { kind: "system", name: "id" }, "eq");
    add("id_in", list(GraphQLID), { kind: "system", name: "id" }, "in");
    uniqueFields.id = { type: GraphQLID };
    for (const name of ["createdAt", "updatedAt", "publishedAt"] as const) {
      for (const op of ["lt", "lte", "gt", "gte"] as const) {
        add(`${name}_${op}`, DateTimeScalar, { kind: "system", name }, op);
      }
      orderValues[`${name}_ASC`] = { value: `${name}_ASC` };
      orderValues[`${name}_DESC`] = { value: `${name}_DESC` };
    }

    for (const field of model.fields) {
      if (!field.filterable || !INDEXABLE_TYPES[field.type]) continue;
      const type =
        field.type === "enum"
          ? enumTypes.get(field.config?.enumerationId ?? "")
          : SCALARS[field.type];
      if (!type) continue;
      const target = { kind: "field", field } as const;
      if (field.list) {
        add(`${field.apiId}_contains_some`, list(type), target, "contains_some");
        add(`${field.apiId}_contains_all`, list(type), target, "contains_all");
        add(`${field.apiId}_contains_none`, list(type), target, "contains_none");
        continue;
      }
      add(field.apiId, type, target, "eq");
      add(`${field.apiId}_not`, type, target, "not");
      add(`${field.apiId}_in`, list(type), target, "in");
      add(`${field.apiId}_not_in`, list(type), target, "not_in");
      if (COMPARABLE[field.type]) {
        for (const op of ["lt", "lte", "gt", "gte"] as const) {
          add(`${field.apiId}_${op}`, type, target, op);
        }
      }
      if (TEXTUAL[field.type]) {
        for (const op of [
          "contains",
          "not_contains",
          "starts_with",
          "not_starts_with",
          "ends_with",
          "not_ends_with",
        ] as const) {
          add(`${field.apiId}_${op}`, type, target, op);
        }
      }
      if (field.unique) uniqueFields[field.apiId] = { type };
      orderValues[`${field.apiId}_ASC`] = { value: `${field.apiId}_ASC` };
      orderValues[`${field.apiId}_DESC`] = { value: `${field.apiId}_DESC` };
    }

    const whereInput: GraphQLInputObjectType = new GraphQLInputObjectType({
      name: `${model.apiId}WhereInput`,
      fields: () => ({
        ...whereFields,
        AND: { type: list(whereInput) },
        OR: { type: list(whereInput) },
        NOT: { type: list(whereInput) },
      }),
    });
    const uniqueInput = new GraphQLInputObjectType({
      name: `${model.apiId}WhereUniqueInput`,
      fields: uniqueFields,
    });
    const orderByEnum = new GraphQLEnumType({
      name: `${model.apiId}OrderByInput`,
      values: orderValues,
    });
    return { keys, whereInput, uniqueInput, orderByEnum };
  }

  if (Object.keys(queryFields).length === 0) {
    queryFields._empty = {
      type: GraphQLBoolean,
      description: "Present until the schema has a model.",
      resolve: () => null,
    };
  }

  return new GraphQLSchema({
    query: new GraphQLObjectType({ name: "Query", fields: queryFields }),
    // Component and union types are reachable only through fields; list them so they all exist.
    types: [...objectTypes.values()],
  });
}
