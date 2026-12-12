import type { ModelDef } from "@tessera-cms/core";
import { renderJsonTemplate, renderTemplate } from "@tessera-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  type Backend,
  changeSchema,
  directOutbound,
  errorCode,
  field,
  newBackend,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";
import { callUrl, renderCall } from "./lib/remoteCalls";
import { blockedHostReason, checkRemoteUrl, safeFetch } from "./lib/remoteFetch";
import { parseSdl } from "./lib/remoteSdl";

const SDL = `type Item {
  id: ID
  title: String
  price: Float
}
`;

/** Answers the fake source's routes; `fail` makes every call a 500. */
function fakeSource() {
  const state = { calls: [] as { url: string; headers: Record<string, string> }[], fail: false };
  const items: Record<string, { id: string; title: string; price: number }> = {
    "sku-1": { id: "sku-1", title: "Blue shirt", price: 29.5 },
    "sku-2": { id: "sku-2", title: "Red hat", price: 12 },
  };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | string, init?: RequestInit) => {
      const url = new URL(String(input));
      state.calls.push({
        url: url.toString(),
        headers: Object.fromEntries(new Headers(init?.headers).entries()),
      });
      if (state.fail) return new Response("down", { status: 500 });
      const json = (body: unknown) =>
        new Response(JSON.stringify(body), { headers: { "Content-Type": "application/json" } });
      if (url.pathname === "/items") {
        const q = url.searchParams.get("q") ?? "";
        return json({
          items: Object.values(items).filter((item) => item.title.toLowerCase().includes(q)),
        });
      }
      const match = /^\/items\/(.+)$/.exec(url.pathname);
      const item = match?.[1] ? items[decodeURIComponent(match[1])] : undefined;
      return item ? json(item) : new Response("{}", { status: 404 });
    }),
  );
  return state;
}

async function setupRemote(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  const sourceRowId = await owner.mutation(api.remoteSources.create, {
    environmentId,
    kind: "rest",
    name: "Shop",
  });
  await owner.mutation(api.remoteSources.setSecret, {
    id: sourceRowId,
    name: "apiKey",
    value: "sk_test_supersecret_1234",
  });
  await owner.mutation(api.remoteSources.update, {
    id: sourceRowId,
    settings: {
      name: "Shop",
      kind: "rest",
      url: "https://shop.example.com",
      headers: [{ name: "Authorization", value: "Bearer {{secrets.apiKey}}" }],
      typePrefix: "Shop",
      sdl: SDL,
      rootFields: [
        {
          name: "shopItems",
          args: [{ name: "q", type: "String", required: true }],
          returnType: "Item",
          list: true,
          request: { path: "items?q={{args.q}}", resultPath: "items" },
        },
      ],
      externalTypes: [
        {
          type: "Item",
          search: { path: "items?q={{query}}", resultPath: "items" },
          lookup: { path: "items/{{id}}" },
          idPath: "id",
          titlePath: "title",
        },
      ],
      debug: true,
      timeoutMs: 5000,
      cacheTtlSeconds: 300,
      staleIfErrorSeconds: 3600,
      rateLimitPerMinute: 0,
    },
  });
  const source = await owner.query(api.remoteSources.get, { id: sourceRowId });
  const productModel: ModelDef = {
    id: "mdl_product",
    apiId: "Product",
    pluralApiId: "Products",
    displayName: "Product",
    kind: "model",
    fields: [
      field({ id: "fld_name", apiId: "name", type: "string" }),
      field({ id: "fld_sku", apiId: "sku", type: "string" }),
      field({
        id: "fld_details",
        apiId: "details",
        type: "remote",
        config: {
          remoteSourceId: source.sourceId,
          remoteType: "Item",
          remoteRequest: { path: "items/{{doc.sku}}" },
        },
      }),
      field({
        id: "fld_pick",
        apiId: "pick",
        type: "externalReference",
        config: { remoteSourceId: source.sourceId, remoteType: "Item" },
      }),
    ],
  };
  await changeSchema(owner, environmentId, [{ op: "createModel", model: productModel }]);
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Website",
    permissions: ["content:read"],
    stages: ["DRAFT", "PUBLISHED"],
  });
  const graphql = async (query: string) => {
    const response = await t.fetch("/graphql", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ query }),
    });
    return await response.json();
  };
  const product = async (data: Record<string, unknown>) =>
    await owner.mutation(api.entries.create, { environmentId, modelApiId: "Product", data });
  return { ...project, sourceRowId, sourceId: source.sourceId, graphql, product, token };
}

beforeEach(() => {
  vi.stubEnv("TESSERA_ENCRYPTION_KEY", "test-encryption-key-0123456789abcdef");
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("remote source settings", () => {
  it("validates SDL", () => {
    expect(parseSdl(SDL)).toHaveProperty("types");
    const problems = (sdl: string) => {
      const parsed = parseSdl(sdl);
      return "problems" in parsed ? parsed.problems : [];
    };
    expect(problems("type Item { tags: [Tag] }")[0]).toContain('unknown type "Tag"');
    expect(problems("type Item { title(locale: String): String }")[0]).toContain(
      "can't take arguments",
    );
    expect(problems("union Thing = A | B")[0]).toContain("union isn't supported");
    expect(problems("type Item { id: ID")[0]).toContain("Syntax Error");
    expect(problems("type String { id: ID }")[0]).toContain("built-in scalar");
  });

  it("renders templates: URL-encoded paths, typed JSON variables", () => {
    const vars = { doc: { sku: "a b/c", price: 9.5, tags: ["x"] }, locale: "de" };
    expect(renderTemplate("items/{{doc.sku}}?l={{locale}}", vars, encodeURIComponent)).toBe(
      "items/a%20b%2Fc?l=de",
    );
    expect(
      renderJsonTemplate(
        '{"sku": "{{doc.sku}}", "price": "{{doc.price}}", "n": "x-{{doc.sku}}"}',
        vars,
      ),
    ).toEqual({ sku: "a b/c", price: 9.5, n: "x-a b/c" });
    expect(renderJsonTemplate('{"missing": "{{doc.nope}}"}', vars)).toEqual({ missing: null });
    const call = renderCall(
      { sourceId: "rsc_x", kind: "graphql" },
      { query: "query ($s: String) { item(sku: $s) { id } }", variables: '{"s": "{{doc.sku}}"}' },
      vars,
    );
    expect(JSON.parse(call.body ?? "")).toEqual({
      query: "query ($s: String) { item(sku: $s) { id } }",
      variables: { s: "a b/c" },
    });
    expect(callUrl("https://x.test/api/", "/items/1")).toBe("https://x.test/api/items/1");
  });

  it("refuses private, loopback and link-local targets unless allowed", async () => {
    for (const host of [
      "127.0.0.1",
      "10.1.2.3",
      "172.20.0.1",
      "192.168.1.10",
      "169.254.169.254",
      "localhost",
      "api.localhost",
      "[::1]",
      "[fd00::1]",
      "[::ffff:7f00:1]",
    ]) {
      expect(blockedHostReason(host), host).toBeDefined();
    }
    expect(blockedHostReason("api.stripe.com")).toBeUndefined();
    expect(blockedHostReason("8.8.8.8")).toBeUndefined();
    expect(() => checkRemoteUrl("http://127.0.0.1:4000/x")).toThrow(/TESSERA_REMOTE_ALLOW_PRIVATE/);
    expect(() => checkRemoteUrl("file:///etc/passwd")).toThrow(/http or https/);
    vi.stubEnv("TESSERA_REMOTE_ALLOW_PRIVATE", "1");
    expect(checkRemoteUrl("http://127.0.0.1:4000/x").hostname).toBe("127.0.0.1");
    vi.unstubAllEnvs();

    // A redirect to a private address is refused like a direct request.
    vi.stubGlobal(
      "fetch",
      vi.fn(
        async () =>
          new Response(null, { status: 302, headers: { Location: "http://169.254.169.254/" } }),
      ),
    );
    await expect(
      safeFetch(
        directOutbound,
        "https://example.com/",
        { method: "GET", headers: {} },
        { timeoutMs: 1000 },
      ),
    ).rejects.toThrow(/private address/);

    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    const id = await owner.mutation(api.remoteSources.create, { environmentId, kind: "rest" });
    const settings = (await owner.query(api.remoteSources.get, { id })).settings;
    expect(
      await errorCode(
        owner.mutation(api.remoteSources.update, {
          id,
          settings: { ...settings, url: "http://10.0.0.5/api" },
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    expect(
      await errorCode(
        owner.mutation(api.remoteSources.update, {
          id,
          settings: { ...settings, sdl: "type X {" },
        }),
      ),
    ).toBe("VALIDATION_FAILED");
  });

  it("never returns secrets, and seals them at rest", async () => {
    const t = newBackend();
    const { owner, environmentId, sourceRowId } = await setupRemote(t);
    const source = await owner.query(api.remoteSources.get, { id: sourceRowId });
    expect(source.secrets).toEqual([{ name: "apiKey", hint: "••••1234" }]);
    expect(JSON.stringify(source)).not.toContain("supersecret");
    const list = await owner.query(api.remoteSources.list, { environmentId });
    expect(JSON.stringify(list)).not.toContain("supersecret");
    const row = await t.run(async (ctx) => await ctx.db.get(sourceRowId));
    expect(JSON.stringify(row)).not.toContain("supersecret");
    expect(row?.secrets[0]?.sealed).toMatch(/^v1\./);
  });
});

describe("remote content in the Content API", () => {
  it("resolves remote fields, external references and top-level fields in GraphQL", async () => {
    const fake = fakeSource();
    const t = newBackend();
    const { owner, graphql, product, sourceId, sourceRowId } = await setupRemote(t);
    await product({
      name: "Shirt",
      sku: "sku-1",
      pick: { source: sourceId, type: "Item", id: "sku-2", label: "Red hat" },
    });

    const result = await graphql(`{
      products(stage: DRAFT) {
        name
        details { id title price }
        pick { id label record { title } }
      }
      shopItems(q: "hat") { title }
    }`);
    expect(result.errors).toBeUndefined();
    expect(result.data).toEqual({
      products: [
        {
          name: "Shirt",
          details: { id: "sku-1", title: "Blue shirt", price: 29.5 },
          pick: { id: "sku-2", label: "Red hat", record: { title: "Red hat" } },
        },
      ],
      shopItems: [{ title: "Red hat" }],
    });
    // The secret reached the source, and only redacted in the debug log.
    expect(fake.calls[0]?.headers.authorization).toBe("Bearer sk_test_supersecret_1234");
    const logs = await owner.query(api.remoteSources.debugLogs, { id: sourceRowId });
    expect(logs.length).toBeGreaterThan(0);
    expect(JSON.stringify(logs)).not.toContain("supersecret");
    expect(logs[0]?.requestHeaders).toContainEqual({ name: "Authorization", value: "[redacted]" });
  });

  it("gives a failing source's field null and an error, without failing the query", async () => {
    const fake = fakeSource();
    fake.fail = true;
    const t = newBackend();
    const { graphql, product } = await setupRemote(t);
    await product({ name: "Shirt", sku: "sku-1" });
    const result = await graphql("{ products(stage: DRAFT) { name details { title } } }");
    expect(result.data).toEqual({ products: [{ name: "Shirt", details: null }] });
    expect(result.errors).toHaveLength(1);
    expect(result.errors[0].path).toEqual(["products", 0, "details"]);
    expect(result.errors[0].extensions.code).toBe("REMOTE_HTTP_ERROR");
  });

  it("serves cached responses, and stale ones when the source fails", async () => {
    const fake = fakeSource();
    const t = newBackend();
    const { graphql, product, owner, sourceRowId } = await setupRemote(t);
    await product({ name: "Shirt", sku: "sku-1" });
    const query = "{ products(stage: DRAFT) { details { title } } }";
    expect((await graphql(query)).data.products[0].details.title).toBe("Blue shirt");
    expect(fake.calls).toHaveLength(1);

    // A cache hit: no second call.
    expect((await graphql(query)).data.products[0].details.title).toBe("Blue shirt");
    expect(fake.calls).toHaveLength(1);

    // Past its TTL with the source down: the stale response is served.
    await t.run(async (ctx) => {
      for (const row of await ctx.db.query("remoteCache").collect()) {
        await ctx.db.patch(row._id, { expiresAt: Date.now() - 1000 });
      }
    });
    fake.fail = true;
    const stale = await graphql(query);
    expect(stale.errors).toBeUndefined();
    expect(stale.data.products[0].details.title).toBe("Blue shirt");
    expect(fake.calls).toHaveLength(2);

    // "Clear cache": nothing left to fall back on.
    await owner.mutation(api.remoteSources.clearCache, { id: sourceRowId });
    const cleared = await graphql(query);
    expect(cleared.data.products[0].details).toBeNull();
  });

  it("validates external references by shape and resolves them in REST", async () => {
    fakeSource();
    const t = newBackend();
    const { owner, environmentId, product, sourceId, token } = await setupRemote(t);
    for (const pick of [
      { source: sourceId, type: "Item" },
      { source: "rsc_other", type: "Item", id: "sku-1" },
      { source: sourceId, type: "Item", id: "sku-1", price: 3 },
    ]) {
      expect(await errorCode(product({ name: "Bad", pick }))).toBe("VALIDATION_FAILED");
    }
    expect(
      await errorCode(
        owner.mutation(api.entries.create, {
          environmentId,
          modelApiId: "Product",
          data: { details: { title: "set by hand" } },
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    const entryId: Id<"entries"> = await product({
      name: "Shirt",
      sku: "sku-1",
      pick: { source: sourceId, type: "Item", id: "sku-2" },
    });

    const response = await t.fetch(`/rest/v1/products/${entryId}?stage=DRAFT&populate=1`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const body = await response.json();
    expect(body.data.fields.details).toEqual({ id: "sku-1", title: "Blue shirt", price: 29.5 });
    expect(body.data.fields.pick).toEqual({
      source: sourceId,
      type: "Item",
      id: "sku-2",
      record: { id: "sku-2", title: "Red hat", price: 12 },
    });

    // The picker's search.
    const found = await owner.action(api.remoteSources.search, {
      environmentId,
      sourceId,
      type: "Item",
      text: "shirt",
    });
    expect(found.results).toEqual([{ id: "sku-1", title: "Blue shirt" }]);
  });

  it("refuses to delete a source fields still read", async () => {
    fakeSource();
    const t = newBackend();
    const { owner, sourceRowId } = await setupRemote(t);
    expect(await errorCode(owner.mutation(api.remoteSources.remove, { id: sourceRowId }))).toBe(
      "CONFLICT",
    );
  });

  it("previews a remote field for an entry; an unsaved request only for schema writers", async () => {
    fakeSource();
    const t = newBackend();
    const { owner, projectId, product, sourceId } = await setupRemote(t);
    const entryId: Id<"entries"> = await product({ name: "Shirt", sku: "sku-1" });
    const saved = await owner.action(api.remoteSources.previewField, {
      entryId,
      fieldApiId: "details",
      locale: "en",
    });
    expect(saved.outcome.ok).toBe(true);
    expect(JSON.parse(saved.outcome.data ?? "null")).toEqual({
      id: "sku-1",
      title: "Blue shirt",
      price: 29.5,
    });

    const draft = { sourceId, request: { path: "items/sku-2" }, list: false };
    const unsaved = await owner.action(api.remoteSources.previewField, {
      entryId,
      fieldApiId: "",
      locale: "en",
      draft,
    });
    expect(JSON.parse(unsaved.outcome.data ?? "null")).toMatchObject({ title: "Red hat" });

    // A content reader sees saved fields' data, but can't send requests of its own.
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const viewed = await viewer.action(api.remoteSources.previewField, {
      entryId,
      fieldApiId: "details",
      locale: "en",
    });
    expect(viewed.outcome.ok).toBe(true);
    expect(
      await errorCode(
        viewer.action(api.remoteSources.previewField, {
          entryId,
          fieldApiId: "",
          locale: "en",
          draft,
        }),
      ),
    ).toBe("FORBIDDEN");
  });
});
