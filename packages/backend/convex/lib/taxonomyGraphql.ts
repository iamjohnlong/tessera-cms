import type { ModelDef } from "@tessera-cms/core";
import {
  type GraphQLFieldConfigMap,
  GraphQLID,
  GraphQLList,
  GraphQLNonNull,
  GraphQLObjectType,
  GraphQLString,
} from "graphql";
import type { Doc } from "../_generated/dataModel";
import { loadView, type QueryScope } from "./contentQuery";
import type { EntryView } from "./entryView";
import type { GraphQLContext, Source } from "./graphqlSchema";
import { childEntries } from "./hierarchy";
import { getTerm, termAncestors } from "./taxonomies";

/**
 * The Content API's taxonomy and hierarchy parts (docs/TAXONOMIES.md): the `TaxonomyTerm`
 * type taxonomy fields resolve to, and the `parent`, `children`, `ancestors` and `path` fields
 * of hierarchical models.
 */

/** A term as its resolvers see it: the stored row and where it was read. */
interface TermSource {
  term: Doc<"taxonomyTerms">;
  scope: QueryScope;
}

export const TaxonomyTermType: GraphQLObjectType<TermSource, GraphQLContext> =
  new GraphQLObjectType<TermSource, GraphQLContext>({
    name: "TaxonomyTerm",
    description: "A term of a taxonomy: a node of its tree.",
    fields: () => ({
      id: { type: new GraphQLNonNull(GraphQLID), resolve: ({ term }) => term.termId },
      apiId: { type: new GraphQLNonNull(GraphQLString), resolve: ({ term }) => term.apiId },
      name: {
        type: new GraphQLNonNull(GraphQLString),
        description: "In the first of the requested locales with a translation, else the default.",
        resolve: ({ term, scope }) =>
          scope.chain.map((code) => term.names?.[code]).find((name) => name !== undefined) ??
          term.name,
      },
      taxonomy: {
        type: new GraphQLNonNull(GraphQLString),
        description: "The taxonomy's apiId.",
        resolve: ({ term, scope }) =>
          scope.snapshot.taxonomies?.find((taxonomy) => taxonomy.id === term.taxonomyId)?.apiId ??
          term.taxonomyId,
      },
      parent: {
        type: TaxonomyTermType,
        resolve: async ({ term, scope }) => {
          const parent = term.parentId
            ? await getTerm(scope.ctx, term.environmentId, term.parentId)
            : null;
          return parent ? { term: parent, scope } : null;
        },
      },
      ancestors: {
        type: new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(TaxonomyTermType))),
        description: "The terms above this one, the root first: breadcrumbs.",
        resolve: async ({ term, scope }) =>
          (await termAncestors(scope.ctx, term)).map((ancestor) => ({ term: ancestor, scope })),
      },
      path: {
        type: new GraphQLNonNull(GraphQLString),
        description: "The apiIds from the root to this term, joined by `/`.",
        resolve: async ({ term, scope }) =>
          [...(await termAncestors(scope.ctx, term)), term].map((row) => row.apiId).join("/"),
      },
    }),
  });

/** The source of a taxonomy value's item (a term id), or null when the term is gone. */
export async function termSource(item: unknown, scope: QueryScope): Promise<TermSource | null> {
  if (typeof item !== "string") return null;
  const term = await getTerm(scope.ctx, scope.environment._id, item);
  return term ? { term, scope } : null;
}

/**
 * The fields of a hierarchical model's type. `type` is the model's own type; entries the
 * request can't read (other stage, not public) are left out.
 */
export function hierarchyFields(args: {
  model: ModelDef;
  type: () => GraphQLObjectType<Source, GraphQLContext>;
  view: (source: Source) => EntryView;
  readable: (modelApiId: string, stage: string) => boolean;
  toSource: (view: EntryView, scope: QueryScope) => Source;
}): GraphQLFieldConfigMap<Source, GraphQLContext> {
  const { model, view, readable, toSource } = args;
  const sourcesOf = async (ids: readonly string[], scope: QueryScope) => {
    const views = await Promise.all(ids.map((id) => loadView(scope, id)));
    return views.flatMap((loaded) =>
      loaded && readable(loaded.modelApiId, scope.stage) ? [toSource(loaded, scope)] : [],
    );
  };
  const list = () => new GraphQLNonNull(new GraphQLList(new GraphQLNonNull(args.type())));
  return {
    parent: {
      type: args.type(),
      description: "The parent entry; null at the top level or when it isn't in this stage.",
      resolve: async (source) => {
        const parentId = view(source).hierarchy?.parentId;
        return parentId ? ((await sourcesOf([parentId], source.scope))[0] ?? null) : null;
      },
    },
    children: {
      type: list(),
      description: "The child entries in this stage, in their order.",
      resolve: async (source, _args, context) => {
        // A new child joins this list: purged with the model's lists (lib/delivery.ts).
        context.delivery?.list(model.id);
        const children = await childEntries(
          source.scope.ctx,
          source.scope.environment._id,
          model.id,
          view(source).id,
        );
        return await sourcesOf(
          children.map((child) => child._id),
          source.scope,
        );
      },
    },
    ancestors: {
      type: list(),
      description: "The entries above this one, the top level first: breadcrumbs.",
      resolve: async (source) =>
        await sourcesOf(view(source).hierarchy?.ancestorIds ?? [], source.scope),
    },
    path: {
      type: GraphQLString,
      description:
        "The slugs of the ancestors and the entry, like /docs/guides/install; null when one of them has no slug in this stage.",
      resolve: (source) => view(source).hierarchy?.path ?? null,
    },
  };
}
