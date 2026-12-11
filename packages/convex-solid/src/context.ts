import type { ConvexClient } from "convex/browser";
import type {
  FunctionArgs,
  FunctionReference,
  FunctionReturnType,
  PaginationResult,
} from "convex/server";
import { type Accessor, createContext, createMemo, from, useContext } from "solid-js";

export const ConvexContext = createContext<ConvexClient>();

export function useConvex(): ConvexClient {
  const client = useContext(ConvexContext);
  if (!client) throw new Error("useConvex must be used inside <ConvexAuthProvider>");
  return client;
}

/** A function that runs a Convex mutation; pair it with `useMutation({ mutationFn })`. */
export function useConvexMutation<Mutation extends FunctionReference<"mutation">>(
  mutation: Mutation,
): (args: FunctionArgs<Mutation>) => Promise<FunctionReturnType<Mutation>> {
  const client = useConvex();
  return (args) => client.mutation(mutation, args);
}

/** A function that runs a Convex action (functions that fetch, store files and the like). */
export function useConvexAction<Action extends FunctionReference<"action">>(
  action: Action,
): (args: FunctionArgs<Action>) => Promise<FunctionReturnType<Action>> {
  const client = useConvex();
  return (args) => client.action(action, args);
}

type PaginatedItem<Query extends FunctionReference<"query">> =
  FunctionReturnType<Query> extends PaginationResult<infer Item> ? Item : never;

export type PaginationStatus = "LoadingFirstPage" | "CanLoadMore" | "LoadingMore" | "Exhausted";

export interface PaginatedQuery<Item> {
  /** Every item loaded so far, across pages. Empty while `status()` is `"LoadingFirstPage"`. */
  results: Accessor<Item[]>;
  status: Accessor<PaginationStatus>;
  /** Asks for `numItems` more; false when nothing more can load right now. */
  loadMore: (numItems: number) => boolean;
}

interface PaginatedSnapshot<Item> {
  results: Item[];
  status: PaginationStatus;
  loadMore: (numItems: number) => boolean;
}

/**
 * The Solid counterpart of `usePaginatedQuery`, on Convex's framework-agnostic paginated
 * subscription. `args` excludes `paginationOpts`; return `"skip"` to pause.
 */
export function createPaginatedQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: Accessor<Omit<FunctionArgs<Query>, "paginationOpts"> | "skip">,
  options: { initialNumItems: number },
): PaginatedQuery<PaginatedItem<Query>> {
  const client = useConvex();
  const snapshot = createMemo(() => {
    const current = args();
    if (current === "skip") return undefined;
    return from<PaginatedSnapshot<PaginatedItem<Query>>>((next, error) => {
      const unsubscribe = client.onPaginatedUpdate_experimental(
        query,
        current as FunctionArgs<Query>,
        options,
        () => {
          const value = unsubscribe.getCurrentValue();
          if (value) next(value as PaginatedSnapshot<PaginatedItem<Query>>);
        },
        error,
      );
      return unsubscribe;
    });
  });
  return {
    results: () => snapshot()?.results ?? [],
    status: () => snapshot()?.status ?? "LoadingFirstPage",
    loadMore: (numItems) => snapshot()?.loadMore(numItems) ?? false,
  };
}
