import { afterEach, describe, expect, it, vi } from "vitest";
import { changeSchema, newBackend, postModel, setupProject } from "../test/setup";
import { api } from "./_generated/api";

/**
 * `cacheTags` on webhook events (docs/WEBHOOKS.md): the surrogate keys of the cached reads an
 * event makes stale, so a frontend that caches by tag can drop exactly those.
 */

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

async function setup(template?: string) {
  vi.useFakeTimers();
  const t = newBackend();
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
  const bodies: Record<string, unknown>[] = [];
  vi.stubGlobal(
    "fetch",
    vi.fn(async (_url: string, init: RequestInit) => {
      bodies.push(JSON.parse(String(init.body)));
      return new Response("ok");
    }),
  );
  await owner.mutation(api.webhooks.create, {
    environmentId,
    name: "Revalidate",
    url: "https://site.example.com/api/revalidate",
    enabled: true,
    events: ["entry.create", "entry.publish", "entry.unpublish", "entry.delete"],
    modelIds: [],
    stages: [],
    // The keys don't depend on the entry's data being sent.
    includePayload: false,
    ...(template === undefined ? {} : { template }),
  });
  const run = () => t.finishAllScheduledFunctions(vi.runAllTimers);
  return { ...project, bodies, run };
}

describe("webhook cacheTags", () => {
  it("list the keys a publish, unpublish or delete makes stale, and none for drafts", async () => {
    const { owner, environmentId, bodies, run } = await setup();
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello" },
    });
    await owner.mutation(api.entries.publish, { entryId });
    await owner.mutation(api.entries.unpublish, { entryId });
    await owner.mutation(api.entries.remove, { entryId });
    await run();

    const keys = [`entry:${entryId}`, `m:${postModel.id}`];
    // By event type: the deliveries of one run arrive in any order.
    expect(Object.fromEntries(bodies.map((body) => [body.type, body.cacheTags]))).toEqual({
      // Drafts are never cached, so saving one makes nothing stale.
      "entry.create": [],
      "entry.publish": keys,
      "entry.unpublish": keys,
      // A delete has no stage: it concerns every stage.
      "entry.delete": keys,
    });
  });

  it("are available to payload templates as an array", async () => {
    const { owner, environmentId, bodies, run } = await setup(
      '{"tags":"{{ cacheTags }}","first":"{{ cacheTags | first }}"}',
    );
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "Hello" },
    });
    await owner.mutation(api.entries.publish, { entryId });
    await run();
    // The create's body (a draft) has no keys.
    expect(bodies).toContainEqual({
      tags: [`entry:${entryId}`, `m:${postModel.id}`],
      first: `entry:${entryId}`,
    });
  });
});
