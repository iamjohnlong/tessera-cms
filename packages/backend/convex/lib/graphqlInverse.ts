import type { FieldDef, ReferencePair } from "@tessera-cms/core";
import {
  type GraphQLEnumType,
  type GraphQLFieldConfigMap,
  type GraphQLInputObjectType,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  type GraphQLObjectType,
  type GraphQLOutputType,
} from "graphql";
import { findPage, type PageArgs } from "./contentPages";
import { type FilterKey, type FindArgs, findEntries, type QueryScope } from "./contentQuery";
import type { EntryView } from "./entryView";
import { distanceFromArgs } from "./geoGraphql";
import { connectionSource, cursorArgs, toGraphQLError } from "./graphqlConnections";
import type { GraphQLContext, Source } from "./graphqlSchema";
import { inverseReadable, ownersWhere } from "./inverseRead";

/**
 * Two-way references (MOD-06) in the GraphQL API: an inverse field is a read of the owning
 * model's entries that point at the entry, in the parent's stage and locales. A list takes the
 * owning model's `where`, `orderBy` and paging arguments and has a `<field>Connection`; a
 * single field gives the latest such entry.
 */
export function inverseFields(deps: {
  pair: ReferencePair;
  field: FieldDef;
  /** The owning model's type, filters and (when it has one) root connection type. */
  type: GraphQLObjectType<Source, GraphQLContext>;
  keys: ReadonlyMap<string, FilterKey>;
  whereInput: GraphQLInputObjectType;
  orderByEnum: GraphQLEnumType;
  connection: GraphQLOutputType | undefined;
  view: (source: Source) => EntryView;
  toSource: (view: EntryView, scope: QueryScope) => Source;
}): GraphQLFieldConfigMap<Source, GraphQLContext> {
  const { pair, field, type, keys } = deps;
  const owner = pair.ownerModel;
  const about = `The inverse of ${owner.apiId}.${pair.owner.apiId}: the ${owner.pluralApiId} that reference this entry there.`;
  const shared = {
    description: field.description ? `${field.description} ${about}` : about,
    ...(field.deprecated
      ? { deprecationReason: field.deprecationReason ?? "No longer supported." }
      : {}),
  };
  /** The parent's scope, or null when the reader can't follow the reference from this side. */
  const scopeOf = (source: Source, context: GraphQLContext): QueryScope | null => {
    if (!inverseReadable(source.scope, pair)) return null;
    // The read depends on the owning model's entries (lib/delivery.ts).
    context.delivery?.list(owner.id);
    return source.scope;
  };
  const find = async (scope: QueryScope, args: FindArgs) => {
    try {
      return (await findEntries(scope, owner, keys, args)).map((view) =>
        deps.toSource(view, scope),
      );
    } catch (error) {
      throw toGraphQLError(error);
    }
  };
  if (!field.list) {
    return {
      [field.apiId]: {
        type,
        ...shared,
        resolve: async (source, _args, context) => {
          const scope = scopeOf(source, context);
          if (!scope) return null;
          const where = ownersWhere(pair, deps.view(source).id);
          return (await find(scope, { where, first: 1 }))[0] ?? null;
        },
      },
    };
  }
  const listArgs = {
    where: { type: deps.whereInput },
    orderBy: { type: deps.orderByEnum, description: "Defaults to updatedAt_DESC." },
    first: { type: GraphQLInt, description: "Page size: 25 by default, at most 100." },
    skip: { type: GraphQLInt },
    ...distanceFromArgs,
    ...cursorArgs,
  };
  const fields: GraphQLFieldConfigMap<Source, GraphQLContext> = {
    [field.apiId]: {
      type: new GraphQLList(new GraphQLNonNull(type)),
      ...shared,
      args: listArgs,
      resolve: async (source, args: PageArgs, context) => {
        const scope = scopeOf(source, context);
        if (!scope) return [];
        const paged = { ...args, where: ownersWhere(pair, deps.view(source).id, args.where) };
        if (args.after == null && args.before == null && args.last == null) {
          return await find(scope, paged);
        }
        try {
          return (await findPage(scope, owner, keys, paged)).edges.map((edge) =>
            deps.toSource(edge.view, scope),
          );
        } catch (error) {
          throw toGraphQLError(error);
        }
      },
    },
  };
  if (deps.connection) {
    fields[`${field.apiId}Connection`] = {
      type: deps.connection,
      description: `${about} As a Relay connection: edges with cursors, page info and a count.`,
      args: listArgs,
      resolve: (source, args: PageArgs, context) => {
        const scope = scopeOf(source, context);
        // Unreadable from this side: an empty connection (`id_in: []` matches nothing).
        const where = scope ? ownersWhere(pair, deps.view(source).id, args.where) : { id_in: [] };
        return connectionSource(scope ?? source.scope, owner, keys, { ...args, where });
      },
    };
  }
  return fields;
}
