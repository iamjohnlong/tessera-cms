import {
  GraphQLBoolean,
  GraphQLError,
  type GraphQLFieldConfig,
  GraphQLInt,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLString,
} from "graphql";
import { ChangeFeedError, type ChangePage, listChanges, MAX_CHANGES_PAGE } from "./changes";
import type { GraphQLContext } from "./graphqlSchema";

/** The change feed (lib/changes.ts) as the GraphQL query `changes(since:, first:)`. */

const requiredString = new GraphQLNonNull(GraphQLString);

const ContentChangeType = new GraphQLObjectType({
  name: "ContentChange",
  description: "One change of the environment's content, in commit order.",
  fields: {
    cursor: { type: requiredString, description: "Pass as `since` to read on after it." },
    type: { type: requiredString, description: "`entry` or `asset`." },
    action: {
      type: requiredString,
      description: "create, update, publish, unpublish, delete, restore or purge.",
    },
    id: { type: requiredString, description: "The entry's or asset's id." },
    model: { type: GraphQLString, description: "The entry's model; null for assets." },
    stages: {
      type: new GraphQLNonNull(new GraphQLList(requiredString)),
      description: "The stages it touched that you may read; empty for assets.",
    },
    locales: {
      type: new GraphQLList(requiredString),
      description: "The locales it touched; null when all of them.",
    },
    at: { type: requiredString, description: "When it happened (ISO 8601)." },
    variant: {
      type: GraphQLString,
      description: "The entry's variant it changed (docs/VARIANTS.md); null for the entry itself.",
    },
  },
});

const ContentChangePageType = new GraphQLObjectType({
  name: "ContentChangePage",
  fields: {
    changes: { type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(ContentChangeType))) },
    cursor: {
      type: requiredString,
      description: "Where to read on from, even when every change on the page was left out.",
    },
    hasMore: { type: new GraphQLNonNull(GraphQLBoolean) },
  },
});

export const changesQueryField: GraphQLFieldConfig<unknown, GraphQLContext> = {
  type: new GraphQLNonNull(ContentChangePageType),
  description:
    "The change feed: changes after `since` (a cursor from an earlier page; the oldest kept change without it), oldest first.",
  args: {
    since: { type: GraphQLString },
    first: {
      type: GraphQLInt,
      description: `Page size: 100 by default, at most ${MAX_CHANGES_PAGE}.`,
    },
  },
  resolve: async (
    _source,
    args: { since?: string | null; first?: number | null },
    context,
  ): Promise<ChangePage> => {
    // The feed moves on every change: never cached (lib/delivery.ts).
    context.delivery?.noStore();
    try {
      return await listChanges(context.ctx, {
        environment: context.environment,
        stages: context.stages,
        guard: context.guard,
        since: args.since ?? undefined,
        limit: args.first ?? undefined,
      });
    } catch (error) {
      if (error instanceof ChangeFeedError) {
        throw new GraphQLError(error.message, { extensions: { code: error.code } });
      }
      throw error;
    }
  },
};
