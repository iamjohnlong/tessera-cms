import {
  hashKey,
  notifyManager,
  type QueryCache,
  type QueryClient,
  type QueryFunction,
  type QueryKey,
  queryOptions,
} from "@tanstack/solid-query";
import type { ConvexClient } from "convex/browser";
import {
  type FunctionArgs,
  type FunctionReference,
  type FunctionReturnType,
  getFunctionName,
  makeFunctionReference,
} from "convex/server";
import { convexToJson, type Value } from "convex/values";

/** `["convexQuery", functionName, args]`; args is "skip" for a disabled query. */
export type ConvexQueryKey = readonly ["convexQuery", string, Record<string, Value> | "skip"];

/** The part of `ConvexClient` the query bridge uses. */
export type ConvexQuerySource = Pick<ConvexClient, "onUpdate" | "query">;

function isConvexQueryKey(queryKey: QueryKey): queryKey is ConvexQueryKey {
  return queryKey.length === 3 && queryKey[0] === "convexQuery" && typeof queryKey[1] === "string";
}

/**
 * Bridges Convex subscriptions into the TanStack Query cache, mirroring the API of
 * `@convex-dev/react-query`. A query key enters the cache → a Convex subscription opens and
 * pushes every new result with `setQueryData`; the key leaves the cache → the subscription closes.
 */
export class ConvexQueryClient {
  readonly convexClient: ConvexQuerySource;
  #queryClient: QueryClient | undefined;
  #unsubscribeCache: (() => void) | undefined;
  readonly #subscriptions = new Map<string, () => void>();

  constructor(convexClient: ConvexQuerySource) {
    this.convexClient = convexClient;
  }

  connect(queryClient: QueryClient): void {
    if (this.#unsubscribeCache) throw new Error("ConvexQueryClient is already connected");
    this.#queryClient = queryClient;
    this.#unsubscribeCache = this.#watch(queryClient.getQueryCache());
  }

  /** Closes every Convex subscription and stops watching the query cache. */
  disconnect(): void {
    this.#unsubscribeCache?.();
    this.#unsubscribeCache = undefined;
    for (const unsubscribe of this.#subscriptions.values()) unsubscribe();
    this.#subscriptions.clear();
  }

  #watch(cache: QueryCache): () => void {
    return cache.subscribe((event) => {
      const { query } = event;
      if (!isConvexQueryKey(query.queryKey) || query.queryKey[2] === "skip") return;
      if (event.type === "removed") {
        this.#subscriptions.get(query.queryHash)?.();
        this.#subscriptions.delete(query.queryHash);
        return;
      }
      if (event.type !== "added" || this.#subscriptions.has(query.queryHash)) return;
      const [, name, args] = query.queryKey;
      const queryKey = query.queryKey;
      const unsubscribe = this.convexClient.onUpdate(
        makeFunctionReference<"query">(name),
        args,
        (value) => {
          notifyManager.batch(() => this.#queryClient?.setQueryData(queryKey, value));
        },
        (error) => {
          query.setState({
            error,
            errorUpdateCount: query.state.errorUpdateCount + 1,
            errorUpdatedAt: Date.now(),
            fetchFailureCount: query.state.fetchFailureCount + 1,
            fetchFailureReason: error,
            fetchStatus: "idle",
            status: "error",
          });
        },
      );
      this.#subscriptions.set(query.queryHash, unsubscribe);
    });
  }

  /** Default `queryFn`: one-shot Convex query for convex keys, `otherFetch` for the rest. */
  queryFn(otherFetch?: QueryFunction): QueryFunction {
    return async (context) => {
      const { queryKey } = context;
      if (isConvexQueryKey(queryKey)) {
        const [, name, args] = queryKey;
        if (args === "skip") throw new Error("A skipped Convex query must not run");
        return await this.convexClient.query(makeFunctionReference<"query">(name), args);
      }
      if (otherFetch) return await otherFetch(context);
      throw new Error(`Not a Convex query key: ${JSON.stringify(queryKey)}`);
    };
  }

  /** Default `queryKeyHashFn`: stable hashes from Convex's JSON encoding of the args. */
  hashFn(otherHashKey: (queryKey: QueryKey) => string = hashKey): (queryKey: QueryKey) => string {
    return (queryKey) =>
      isConvexQueryKey(queryKey)
        ? `convexQuery|${queryKey[1]}|${queryKey[2] === "skip" ? "skip" : JSON.stringify(convexToJson(queryKey[2]))}`
        : otherHashKey(queryKey);
  }
}

/**
 * Query options for a Convex query, kept live by `ConvexQueryClient`. Pass `"skip"` to disable.
 * Use with `useQuery(() => convexQuery(api.x.y, args))` or `queryClient.ensureQueryData(...)`.
 */
export function convexQuery<Query extends FunctionReference<"query">>(
  query: Query,
  args: FunctionArgs<Query> | "skip",
) {
  const key: ConvexQueryKey = ["convexQuery", getFunctionName(query), args];
  return queryOptions<FunctionReturnType<Query>, Error, FunctionReturnType<Query>, ConvexQueryKey>({
    queryKey: key,
    staleTime: Number.POSITIVE_INFINITY,
    enabled: args !== "skip",
  });
}
