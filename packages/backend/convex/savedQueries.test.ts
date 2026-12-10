import type { Infer } from "convex/values";
import { describe, expect, it } from "vitest";
import {
  addMember,
  type Backend,
  errorCode,
  newBackend,
  setupProject,
  signUp,
} from "../test/setup";
import { api } from "./_generated/api";
import type { MutationCtx } from "./_generated/server";
import { secureMutationCtx } from "./lib/functions";
import type { savedRequestV } from "./lib/playgroundSchema";
import { MAX_VERSIONS } from "./savedQueries";

/** Saved queries of the API playground (convex/savedQueries.ts, DX-03). */

type SavedRequest = Infer<typeof savedRequestV>;

const content = (query: string, extra: Partial<SavedRequest> = {}): SavedRequest => ({
  endpoint: "content",
  query,
  ...extra,
});

/** A project with its owner, a developer (settings:write), an editor and a viewer. */
async function setup(t: Backend) {
  const { owner, projectId } = await setupProject(t);
  const developer = await addMember(t, projectId, "dev", "developer");
  const editor = await addMember(t, projectId, "editor", "editor");
  const viewer = await addMember(t, projectId, "viewer", "viewer");
  return { owner, developer, editor, viewer, projectId };
}

describe("saved queries", () => {
  it("saves, lists, changes and deletes a personal query, keeping earlier requests as versions", async () => {
    const t = newBackend();
    const { viewer, projectId } = await setup(t);
    const savedQueryId = await viewer.mutation(api.savedQueries.create, {
      projectId,
      name: "  Latest posts ",
      description: "The five newest",
      folder: "Blog",
      tags: ["posts", "posts", " home "],
      shared: false,
      request: content("{ posts { id } }", {
        variables: '{"first":5}',
        headers: [
          { name: "Tessera-Locales", value: "de,en" },
          { name: " ", value: "dropped" },
        ],
        context: { stage: "DRAFT", locales: ["de", "en"], stega: false },
      }),
    });
    const [saved] = await viewer.query(api.savedQueries.list, { projectId });
    expect(saved).toMatchObject({
      _id: savedQueryId,
      name: "Latest posts",
      description: "The five newest",
      folder: "Blog",
      tags: ["posts", "home"],
      shared: false,
      mine: true,
      editable: true,
      owner: "viewer",
      revision: 1,
      request: {
        endpoint: "content",
        query: "{ posts { id } }",
        variables: '{"first":5}',
        headers: [{ name: "Tessera-Locales", value: "de,en" }],
        context: { stage: "DRAFT", locales: ["de", "en"] },
      },
    });

    // Renaming keeps the revision; a new request bumps it and keeps the old one.
    await viewer.mutation(api.savedQueries.update, { savedQueryId, name: "Newest", folder: null });
    expect(await viewer.query(api.savedQueries.versions, { savedQueryId })).toEqual([]);
    await viewer.mutation(api.savedQueries.update, {
      savedQueryId,
      request: content("{ posts { id title } }"),
    });
    const [changed] = await viewer.query(api.savedQueries.list, { projectId });
    expect(changed).toMatchObject({ name: "Newest", revision: 2 });
    expect(changed?.folder).toBeUndefined();
    expect(changed?.request.query).toBe("{ posts { id title } }");
    const versions = await viewer.query(api.savedQueries.versions, { savedQueryId });
    expect(versions).toHaveLength(1);
    expect(versions[0]).toMatchObject({ revision: 1, savedBy: "viewer" });
    expect(versions[0]?.request.query).toBe("{ posts { id } }");

    await viewer.mutation(api.savedQueries.remove, { savedQueryId });
    expect(await viewer.query(api.savedQueries.list, { projectId })).toEqual([]);
    await t.run(async (ctx) => {
      expect(await ctx.db.query("savedQueryVersions").collect()).toEqual([]);
    });
  });

  it(`keeps the newest ${MAX_VERSIONS} versions`, async () => {
    const t = newBackend();
    const { viewer, projectId } = await setup(t);
    const savedQueryId = await viewer.mutation(api.savedQueries.create, {
      projectId,
      name: "Counter",
      shared: false,
      request: content("{ a0 }"),
    });
    for (let index = 1; index <= MAX_VERSIONS + 3; index++) {
      await viewer.mutation(api.savedQueries.update, {
        savedQueryId,
        request: content(`{ a${index} }`),
      });
    }
    const versions = await viewer.query(api.savedQueries.versions, { savedQueryId });
    expect(versions).toHaveLength(MAX_VERSIONS);
    expect(versions[0]?.revision).toBe(MAX_VERSIONS + 3);
    expect(versions.at(-1)?.revision).toBe(4);
  });

  it("keeps personal queries to their owner", async () => {
    const t = newBackend();
    const { owner, viewer, editor, projectId } = await setup(t);
    const savedQueryId = await viewer.mutation(api.savedQueries.create, {
      projectId,
      name: "Mine",
      shared: false,
      request: content("{ posts { id } }"),
    });
    for (const other of [editor, owner]) {
      expect(await other.query(api.savedQueries.list, { projectId })).toEqual([]);
      expect(
        await errorCode(other.mutation(api.savedQueries.update, { savedQueryId, name: "Theirs" })),
      ).toBe("NOT_FOUND");
      expect(await errorCode(other.mutation(api.savedQueries.remove, { savedQueryId }))).toBe(
        "NOT_FOUND",
      );
      expect(await errorCode(other.query(api.savedQueries.versions, { savedQueryId }))).toBe(
        "NOT_FOUND",
      );
    }
    expect((await viewer.query(api.savedQueries.list, { projectId }))[0]?.name).toBe("Mine");
  });

  it("takes settings:write to share, and to change or delete a shared query", async () => {
    const t = newBackend();
    const { developer, editor, viewer, projectId } = await setup(t);
    const request = content("{ posts { id } }");
    expect(
      await errorCode(
        editor.mutation(api.savedQueries.create, {
          projectId,
          name: "Team",
          shared: true,
          request,
        }),
      ),
    ).toBe("FORBIDDEN");
    const personal = await editor.mutation(api.savedQueries.create, {
      projectId,
      name: "Editor's",
      shared: false,
      request,
    });
    expect(
      await errorCode(
        editor.mutation(api.savedQueries.update, { savedQueryId: personal, shared: true }),
      ),
    ).toBe("FORBIDDEN");

    const shared = await developer.mutation(api.savedQueries.create, {
      projectId,
      name: "Team",
      shared: true,
      request,
    });
    // Everyone in the project sees it and opens its link; only settings:write changes it.
    const seen = await viewer.query(api.savedQueries.list, { projectId });
    expect(seen).toMatchObject([
      { _id: shared, shared: true, mine: false, editable: false, owner: "dev" },
    ]);
    for (const attempt of [
      viewer.mutation(api.savedQueries.update, { savedQueryId: shared, name: "Hijacked" }),
      viewer.mutation(api.savedQueries.remove, { savedQueryId: shared }),
      editor.mutation(api.savedQueries.update, {
        savedQueryId: shared,
        request: content("{ x }"),
      }),
    ]) {
      expect(await errorCode(attempt)).toBe("FORBIDDEN");
    }

    // Unsharing hands it back to its owner alone, versions included.
    await developer.mutation(api.savedQueries.update, {
      savedQueryId: shared,
      request: content("{ posts { id title } }"),
    });
    expect(await viewer.query(api.savedQueries.versions, { savedQueryId: shared })).toHaveLength(1);
    await developer.mutation(api.savedQueries.update, { savedQueryId: shared, shared: false });
    expect(await viewer.query(api.savedQueries.list, { projectId })).toEqual([]);
    expect(await errorCode(viewer.query(api.savedQueries.versions, { savedQueryId: shared }))).toBe(
      "NOT_FOUND",
    );
    expect(await developer.query(api.savedQueries.versions, { savedQueryId: shared })).toHaveLength(
      1,
    );
  });

  it("is closed to people outside the project", async () => {
    const t = newBackend();
    const { developer, projectId } = await setup(t);
    const savedQueryId = await developer.mutation(api.savedQueries.create, {
      projectId,
      name: "Team",
      shared: true,
      request: content("{ posts { id } }"),
    });
    const outsider = await signUp(t, "outsider");
    await outsider.mutation(api.instance.ensureMember, {});
    expect(await errorCode(outsider.query(api.savedQueries.list, { projectId }))).toBe("NOT_FOUND");
    expect(
      await errorCode(
        outsider.mutation(api.savedQueries.create, {
          projectId,
          name: "Sneaky",
          shared: false,
          request: content("{ x }"),
        }),
      ),
    ).toBe("NOT_FOUND");
    expect(await errorCode(outsider.mutation(api.savedQueries.remove, { savedQueryId }))).toBe(
      "NOT_FOUND",
    );
  });

  it("hides rows from a function that forgot its checks (row-level security)", async () => {
    const t = newBackend();
    const { developer, viewer, editor, projectId } = await setup(t);
    const request = content("{ posts { id } }");
    const personal = await viewer.mutation(api.savedQueries.create, {
      projectId,
      name: "Mine",
      shared: false,
      request,
    });
    const shared = await developer.mutation(api.savedQueries.create, {
      projectId,
      name: "Team",
      shared: true,
      request,
    });
    await viewer.mutation(api.savedQueries.update, {
      savedQueryId: personal,
      request: content("{ y }"),
    });
    const secured = (ctx: MutationCtx) => secureMutationCtx(ctx).db;
    const visible = (ctx: MutationCtx) =>
      Promise.all([
        secured(ctx).query("savedQueries").collect(),
        secured(ctx).query("savedQueryVersions").collect(),
      ]).then(([queries, versions]) => [queries.map((row) => row.name).sort(), versions.length]);

    await viewer.run(async (ctx) => {
      expect(await visible(ctx)).toEqual([["Mine", "Team"], 1]);
    });
    // Another member of the project reaches the shared query only.
    await editor.run(async (ctx) => {
      expect(await visible(ctx)).toEqual([["Team"], 0]);
      const db = secured(ctx);
      expect(await db.get(personal)).toBeNull();
      await expect(db.patch(personal, { name: "Theirs" })).rejects.toThrow();
      await expect(db.delete(personal)).rejects.toThrow();
      expect((await db.get(shared))?.name).toBe("Team");
    });
    const outsider = await signUp(t, "outsider");
    await outsider.mutation(api.instance.ensureMember, {});
    await outsider.run(async (ctx) => {
      expect(await visible(ctx)).toEqual([[], 0]);
      await expect(secured(ctx).patch(shared, { name: "Theirs" })).rejects.toThrow();
    });
  });

  it("never stores credentials", async () => {
    const t = newBackend();
    const { owner, projectId } = await setup(t);
    const [environment] = await owner.query(api.environments.listByProject, { projectId });
    if (!environment) throw new Error("no environment");
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId: environment._id,
      name: "Real",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    const save = (request: Partial<SavedRequest>) =>
      owner.mutation(api.savedQueries.create, {
        projectId,
        name: "Leaky",
        shared: false,
        request: { ...content("{ posts { id } }"), ...request },
      });
    const leaks: Partial<SavedRequest>[] = [
      { headers: [{ name: "Authorization", value: "Bearer anything" }] },
      { headers: [{ name: "authorization", value: "x" }] },
      { headers: [{ name: "Cookie", value: "session=1" }] },
      { headers: [{ name: "X-Custom", value: "Bearer abc.def" }] },
      { headers: [{ name: "X-Custom", value: token }] },
      { variables: JSON.stringify({ token }) },
      { query: `# ${token}\n{ posts { id } }` },
      {
        endpoint: "rest",
        query: "",
        rest: { method: "GET", path: "/Posts", params: [{ name: "token", value: token }] },
      },
      {
        endpoint: "managementRest",
        query: "",
        rest: { method: "POST", path: "/tokens/revoke", params: [], body: `{"secret":"${token}"}` },
      },
    ];
    for (const leak of leaks) expect(await errorCode(save(leak))).toBe("VALIDATION_FAILED");
    const savedQueryId = await save({});
    expect(
      await errorCode(
        owner.mutation(api.savedQueries.update, {
          savedQueryId,
          request: content("{ posts { id } }", {
            headers: [{ name: "Authorization", value: `Bearer ${token}` }],
          }),
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    await t.run(async (ctx) => {
      const stored = JSON.stringify([
        await ctx.db.query("savedQueries").collect(),
        await ctx.db.query("savedQueryVersions").collect(),
      ]);
      expect(stored).not.toContain(token);
      expect(stored.toLowerCase()).not.toContain("authorization");
    });
  });

  it("saves REST requests, and refuses incomplete ones", async () => {
    const t = newBackend();
    const { viewer, projectId } = await setup(t);
    const rest = (request: { method: string; path: string }) =>
      viewer.mutation(api.savedQueries.create, {
        projectId,
        name: "List posts",
        shared: false,
        request: {
          endpoint: "rest",
          query: "ignored",
          rest: { ...request, params: [{ name: "first", value: "5" }] },
        },
      });
    await rest({ method: "get", path: "/Posts" });
    const [saved] = await viewer.query(api.savedQueries.list, { projectId });
    expect(saved?.request).toEqual({
      endpoint: "rest",
      query: "",
      rest: { method: "GET", path: "/Posts", params: [{ name: "first", value: "5" }] },
    });
    expect(await errorCode(rest({ method: "TRACE", path: "/Posts" }))).toBe("VALIDATION_FAILED");
    expect(await errorCode(rest({ method: "GET", path: "Posts" }))).toBe("VALIDATION_FAILED");
    for (const invalid of [
      { name: "", request: content("{ x }") },
      { name: "Empty", request: content("  ") },
      { name: "No request", request: { endpoint: "rest" as const, query: "" } },
    ]) {
      expect(
        await errorCode(
          viewer.mutation(api.savedQueries.create, { projectId, shared: false, ...invalid }),
        ),
      ).toBe("VALIDATION_FAILED");
    }
  });
});
