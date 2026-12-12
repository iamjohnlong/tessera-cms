import type { ModelDef } from "@tessera-cms/core";
import {
  GraphQLBoolean,
  type GraphQLEnumType,
  GraphQLError,
  type GraphQLFieldConfig,
  type GraphQLFieldConfigArgumentMap,
  type GraphQLFieldConfigMap,
  type GraphQLInputObjectType,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  type GraphQLScalarType,
  GraphQLString,
} from "graphql";
import { countEntries, type EntryPage, findPage, type PageArgs } from "./contentPages";
import { ContentQueryError, type FilterKey, type QueryScope } from "./contentQuery";
import type { EntryView } from "./entryView";
import { distanceFromArgs } from "./geoGraphql";
import type { GraphQLContext, Source } from "./graphqlSchema";
import {
  listVersions,
  loadVersion,
  MAX_HISTORY,
  type VersionDetail,
  type VersionSummary,
} from "./versionHistory";

/**
 * The GraphQL API's Relay connections (`<models>Connection`, API-01), the paging arguments of
 * list fields, and entries' `history` and `version(revision:)` (PUB-03). Paging and cursors are
 * lib/contentPages.ts's, versions lib/versionHistory.ts's.
 */

export function toGraphQLError(error: unknown): GraphQLError {
  if (error instanceof ContentQueryError) {
    return new GraphQLError(error.message, { extensions: { code: error.code } });
  }
  return error instanceof GraphQLError ? error : new GraphQLError(String(error));
}

/** The cursor arguments list fields and connections take besides `first` and `skip`. */
export const cursorArgs: GraphQLFieldConfigArgumentMap = {
  last: {
    type: GraphQLInt,
    description: "The last entries (before `before`, if given): at most 100. Excludes `first`.",
  },
  after: { type: GraphQLString, description: "Entries after this cursor." },
  before: { type: GraphQLString, description: "Entries before this cursor." },
};

const nonNull = <T extends GraphQLScalarType | GraphQLObjectType>(type: T) =>
  new GraphQLNonNull(type);

const PageInfoType = new GraphQLObjectType({
  name: "PageInfo",
  description:
    "Where a page sits. A page can be short, even empty, while more entries remain (entries the token can't read, or a page that read its limit of index rows): continue from its cursors.",
  fields: {
    hasNextPage: { type: nonNull(GraphQLBoolean) },
    hasPreviousPage: { type: nonNull(GraphQLBoolean) },
    startCursor: { type: GraphQLString },
    endCursor: { type: GraphQLString },
    pageSize: { type: GraphQLInt, description: "The entries on this page." },
  },
});

const AggregateType = new GraphQLObjectType({
  name: "Aggregate",
  fields: {
    count: {
      type: nonNull(GraphQLInt),
      description:
        "The entries matching `where`, regardless of paging: exact up to 1,000, then 1,000 with `capped`.",
    },
    capped: {
      type: nonNull(GraphQLBoolean),
      description: "Whether more than 1,000 entries match, so `count` reads 1,000.",
    },
  },
});

/** A connection as its resolvers see it: the page and the count, each loaded when asked for. */
export interface ConnectionSource {
  scope: QueryScope;
  page: () => Promise<EntryPage>;
  count: () => Promise<{ count: number; capped: boolean }>;
}

/** Runs `load` once, on first use, with the API's errors. */
function lazy<T>(load: () => Promise<T>): () => Promise<T> {
  let value: Promise<T> | undefined;
  return () => {
    value ??= load().catch((error: unknown) => {
      throw toGraphQLError(error);
    });
    return value;
  };
}

/**
 * What a field of a `<Model>Connection` type resolves to: `model`'s entries matching `args` in
 * `scope`. The root connections use it, and inverse reference fields (lib/graphqlInverse.ts).
 */
export function connectionSource(
  scope: QueryScope,
  model: ModelDef,
  keys: ReadonlyMap<string, FilterKey>,
  args: PageArgs,
): ConnectionSource {
  return {
    scope,
    page: lazy(() => findPage(scope, model, keys, args)),
    count: lazy(() => countEntries(scope, model, keys, args)),
  };
}

/** The `<models>Connection` query of a model. */
export function connectionField(deps: {
  model: ModelDef;
  type: GraphQLObjectType<Source, GraphQLContext>;
  keys: ReadonlyMap<string, FilterKey>;
  whereInput: GraphQLInputObjectType;
  orderByEnum: GraphQLEnumType;
  /** The scope arguments (stage, locales, release, segments) and how they make a scope. */
  scopeArgs: GraphQLFieldConfigArgumentMap;
  scopeOf: (context: GraphQLContext, args: Record<string, unknown>) => QueryScope;
  toSource: (view: EntryView, scope: QueryScope) => Source;
}): GraphQLFieldConfig<unknown, GraphQLContext> {
  const { model, type, keys } = deps;
  const edge = new GraphQLObjectType<{ view: EntryView; cursor: string; scope: QueryScope }>({
    name: `${model.apiId}Edge`,
    fields: {
      node: { type: nonNull(type), resolve: (edge) => deps.toSource(edge.view, edge.scope) },
      cursor: { type: nonNull(GraphQLString) },
    },
  });
  const connection = new GraphQLObjectType<ConnectionSource, GraphQLContext>({
    name: `${model.apiId}Connection`,
    description: `A page of ${model.pluralApiId}, Relay style.`,
    fields: {
      edges: {
        type: new GraphQLNonNull(new GraphQLList(nonNull(edge))),
        resolve: async (source) =>
          (await source.page()).edges.map((item) => ({ ...item, scope: source.scope })),
      },
      pageInfo: {
        type: nonNull(PageInfoType),
        resolve: async (source) => {
          const page = await source.page();
          return { ...page.pageInfo, pageSize: page.edges.length };
        },
      },
      aggregate: { type: nonNull(AggregateType), resolve: (source) => source.count() },
    },
  });
  return {
    type: nonNull(connection),
    description: `${model.pluralApiId} as a Relay connection: edges with cursors, page info and a count.`,
    args: {
      where: { type: deps.whereInput },
      orderBy: {
        type: deps.orderByEnum,
        description: "Defaults to updatedAt_DESC; with _search, the best matches first.",
      },
      first: { type: GraphQLInt, description: "Page size: 25 by default, at most 100." },
      skip: {
        type: GraphQLInt,
        description: "Entries to skip after `after` (before `before` with `last`).",
      },
      ...distanceFromArgs,
      ...cursorArgs,
      ...deps.scopeArgs,
    },
    resolve: (_root, args: PageArgs & Record<string, unknown>, context): ConnectionSource => {
      const scope = deps.scopeOf(context, args);
      context.delivery?.list(model.id);
      return connectionSource(scope, model, keys, args);
    },
  };
}

/** The version types a schema builds once and its models share. */
export interface VersionTypes {
  version: GraphQLObjectType<VersionSummary>;
  versionWithData: GraphQLObjectType<VersionDetail>;
}

/** Types of entries' versions; one set per schema, for its stage and locale enums. */
export function versionTypes(deps: {
  stageEnum: GraphQLEnumType;
  localeEnum: GraphQLEnumType;
  dateTime: GraphQLScalarType;
  json: GraphQLScalarType;
}): VersionTypes {
  const version = new GraphQLObjectType<VersionSummary>({
    name: "EntryVersion",
    description: "A published version of an entry: what one publish copied to its stage.",
    fields: {
      revision: { type: nonNull(GraphQLInt), description: "Counts the entry's publishes." },
      stage: { type: new GraphQLNonNull(deps.stageEnum) },
      locales: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(deps.localeEnum))),
        description: "The locales this publish copied.",
      },
      createdAt: {
        type: nonNull(deps.dateTime),
        resolve: (version) => new Date(version.createdAt).toISOString(),
      },
    },
  });
  const versionWithData = new GraphQLObjectType<VersionDetail>({
    name: "EntryVersionData",
    description: "A published version of an entry with its values.",
    fields: {
      revision: { type: nonNull(GraphQLInt) },
      stage: { type: new GraphQLNonNull(deps.stageEnum) },
      locale: {
        type: new GraphQLNonNull(deps.localeEnum),
        description: "The first locale read; fields fall back through the others.",
      },
      locales: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(deps.localeEnum))),
        description: "The locales this publish copied.",
      },
      createdAt: {
        type: nonNull(deps.dateTime),
        resolve: (version) => new Date(version.createdAt).toISOString(),
      },
      data: {
        type: nonNull(deps.json),
        description:
          "The version's values by field apiId, in the locales read (with their fallbacks). References and assets are ids.",
      },
    },
  });
  return { version, versionWithData };
}

/** An entry's `history` and `version(revision:)` fields; not part of the public API. */
export function versionFields(deps: {
  model: ModelDef;
  types: VersionTypes;
  stageEnum: GraphQLEnumType;
  view: (source: Source) => EntryView;
}): GraphQLFieldConfigMap<Source, GraphQLContext> {
  const { model } = deps;
  const entryOf = async (source: Source, context: GraphQLContext) => {
    const entry = await context.ctx.db.get(deps.view(source).id);
    if (!entry) throw new GraphQLError("Entry not found");
    return entry;
  };
  return {
    history: {
      type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(deps.types.version))),
      description: `The entry's published versions, newest first, in the stages this token can read. Past the environment's version retention, older ones are gone.`,
      args: {
        stage: { type: deps.stageEnum, description: "Only this stage's versions." },
        first: { type: GraphQLInt, description: `25 by default, at most ${MAX_HISTORY}.` },
        skip: { type: GraphQLInt },
      },
      resolve: async (
        source,
        args: { stage?: string | null; first?: number | null; skip?: number | null },
        context,
      ) => {
        const first = args.first ?? 25;
        const skip = args.skip ?? 0;
        if (first < 0 || skip < 0 || first > MAX_HISTORY || skip + first > 1000) {
          throw new GraphQLError(
            `first is 0 to ${MAX_HISTORY}, skip can't be negative and skip + first is at most 1,000`,
            { extensions: { code: "BAD_REQUEST" } },
          );
        }
        const stages = args.stage
          ? context.stages.filter((stage) => stage === args.stage)
          : context.stages;
        return await listVersions(source.scope, await entryOf(source, context), model, {
          stages,
          first,
          skip,
        });
      },
    },
    version: {
      type: deps.types.versionWithData,
      description:
        "One published version by revision, with its values in the locales read; null when there's none this token can read.",
      args: { revision: { type: new GraphQLNonNull(GraphQLInt) } },
      resolve: async (source, args: { revision: number }, context) =>
        await loadVersion(
          source.scope,
          await entryOf(source, context),
          model,
          args.revision,
          context.stages,
        ),
    },
  };
}
