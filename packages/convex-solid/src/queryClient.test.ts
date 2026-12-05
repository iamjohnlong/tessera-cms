import { QueryClient, QueryObserver } from "@tanstack/solid-query";
import { makeFunctionReference } from "convex/server";
import { describe, expect, it } from "vitest";
import { ConvexQueryClient, type ConvexQuerySource, convexQuery } from "./queryClient";

/** A Convex client double: records subscriptions and lets the test push results. */
function fakeConvex() {
  const listeners = new Map<number, (value: unknown) => void>();
  let nextId = 0;
  const source: ConvexQuerySource = {
    onUpdate: ((_query: unknown, _args: unknown, callback: (value: unknown) => void) => {
      const id = nextId++;
      listeners.set(id, callback);
      const unsubscribe = () => listeners.delete(id);
      return Object.assign(unsubscribe, { unsubscribe, getCurrentValue: () => undefined });
    }) as ConvexQuerySource["onUpdate"],
    query: (async () => "initial") as ConvexQuerySource["query"],
  };
  const push = (value: unknown) => {
    for (const listener of listeners.values()) listener(value);
  };
  return { source, push, subscriptionCount: () => listeners.size };
}

function setup() {
  const convex = fakeConvex();
  const bridge = new ConvexQueryClient(convex.source);
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { queryKeyHashFn: bridge.hashFn(), queryFn: bridge.queryFn(), gcTime: 0 },
    },
  });
  bridge.connect(queryClient);
  return { convex, queryClient };
}

const listPosts = makeFunctionReference<"query", { stage: string }, string>("posts:list");

describe("ConvexQueryClient", () => {
  it("pushes subscription results into the cached query data", async () => {
    const { convex, queryClient } = setup();
    const options = convexQuery(listPosts, { stage: "DRAFT" });
    expect(await queryClient.fetchQuery(options)).toBe("initial");
    convex.push("updated");
    expect(queryClient.getQueryData(options.queryKey)).toBe("updated");
  });

  it("shares one subscription per key and closes it when the query is removed", async () => {
    const { convex, queryClient } = setup();
    const options = convexQuery(listPosts, { stage: "DRAFT" });
    const first = new QueryObserver(queryClient, options);
    const second = new QueryObserver(queryClient, options);
    const stopFirst = first.subscribe(() => {});
    const stopSecond = second.subscribe(() => {});
    expect(convex.subscriptionCount()).toBe(1);

    stopFirst();
    stopSecond();
    queryClient.removeQueries({ queryKey: options.queryKey });
    expect(convex.subscriptionCount()).toBe(0);
  });

  it("opens no subscription for a skipped query", () => {
    const { convex, queryClient } = setup();
    const observer = new QueryObserver(queryClient, convexQuery(listPosts, "skip"));
    observer.subscribe(() => {});
    expect(convex.subscriptionCount()).toBe(0);
  });
});
