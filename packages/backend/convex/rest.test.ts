import { describe, expect, it } from "vitest";
import {
  type Backend,
  changeSchema,
  field,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";

const WRITE = [
  "content:read",
  "content:create",
  "content:update",
  "content:delete",
  "content:publish",
];

async function setupRest(t: Backend, permissions = WRITE, stages = ["DRAFT", "PUBLISHED"]) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: postModel },
    {
      op: "createModel",
      model: {
        id: "mdl_author",
        apiId: "Author",
        pluralApiId: "Authors",
        displayName: "Author",
        kind: "model",
        fields: [field({ id: "fld_name", apiId: "name", type: "string" })],
      },
    },
    {
      op: "createModel",
      model: {
        id: "mdl_settings",
        apiId: "SiteSettings",
        pluralApiId: "SiteSettingsList",
        displayName: "Site settings",
        kind: "singleton",
        fields: [field({ id: "fld_site", apiId: "siteName", type: "string" })],
      },
    },
    {
      op: "addField",
      modelId: postModel.id,
      field: field({
        id: "fld_author",
        apiId: "author",
        type: "reference",
        config: { allowedModelIds: ["mdl_author"] },
      }),
    },
  ]);
  const { token } = await owner.mutation(api.apiTokens.create, {
    environmentId,
    name: "Server",
    permissions,
    stages,
  });
  const request = async (method: string, path: string, body?: unknown) => {
    const response = await t.fetch(`/rest/v1/${path}`, {
      method,
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await response.text();
    return { status: response.status, body: text ? JSON.parse(text) : null };
  };
  return { ...project, request };
}

describe("REST Content API", () => {
  it("creates, reads, filters, changes, publishes and deletes entries", async () => {
    const t = newBackend();
    const { request } = await setupRest(t);

    const author = await request("POST", "authors", { name: "Ada" });
    expect(author.status).toBe(201);
    const authorId = author.body.data.id;
    await request("POST", `authors/${authorId}/publish`);

    const created = await request("POST", "posts", { title: "Hello", author: authorId });
    expect(created.status).toBe(201);
    expect(created.body.data).toMatchObject({
      model: "Post",
      stage: "DRAFT",
      documentInStages: ["DRAFT"],
      fields: { title: "Hello", slug: "hello", author: authorId },
    });
    const id = created.body.data.id;
    await request("POST", "posts", { title: "World", rating: 2 });

    const patched = await request("PATCH", `posts/${id}`, { rating: 5 });
    expect(patched.body.data.fields).toMatchObject({ title: "Hello", rating: 5 });

    const published = await request("POST", `posts/${id}/publish`);
    expect(published.body.data).toMatchObject({ stage: "PUBLISHED" });

    // Published by default; populate expands the reference; select keeps the named fields.
    const list = await request("GET", "posts?populate=1&select=title,author");
    expect(list.status).toBe(200);
    expect(list.body.data.map((entry: { fields: unknown }) => entry.fields)).toEqual([
      {
        title: "Hello",
        author: expect.objectContaining({ id: authorId, fields: { name: "Ada" } }),
      },
    ]);

    const where = encodeURIComponent(JSON.stringify({ title_starts_with: "W" }));
    const drafts = await request("GET", `posts?stage=DRAFT&where=${where}`);
    expect(
      drafts.body.data.map((entry: { fields: { title: string } }) => entry.fields.title),
    ).toEqual(["World"]);
    const ordered = await request("GET", "posts?stage=DRAFT&orderBy=title_DESC&first=1&skip=1");
    expect(ordered.body).toMatchObject({
      data: [{ fields: { title: "Hello" } }],
      meta: { first: 1, skip: 1 },
    });

    const one = await request("GET", `posts/${id}`);
    expect(one.body.data.fields.title).toBe("Hello");

    expect((await request("POST", `posts/${id}/unpublish`)).body.data.documentInStages).toEqual([
      "DRAFT",
    ]);
    expect((await request("GET", `posts/${id}`)).status).toBe(404);

    expect((await request("DELETE", `posts/${id}`)).status).toBe(204);
    expect((await request("GET", `posts/${id}?stage=DRAFT`)).status).toBe(404);
  });

  it("upserts and publishes a singleton at its own path", async () => {
    const t = newBackend();
    const { request } = await setupRest(t);
    expect((await request("GET", "siteSettings")).status).toBe(404);
    expect((await request("PUT", "siteSettings", { siteName: "Tessera" })).status).toBe(201);
    expect((await request("PUT", "siteSettings", { siteName: "Tessera 2" })).status).toBe(200);
    await request("POST", "siteSettings/publish");
    const read = await request("GET", "siteSettings");
    expect(read.body.data).toMatchObject({ stage: "PUBLISHED", fields: { siteName: "Tessera 2" } });
  });

  it("answers errors with a code and the matching status", async () => {
    const t = newBackend();
    const { request } = await setupRest(t);
    const invalid = await request("POST", "posts", { title: "x", publishedOn: "June" });
    expect(invalid.status).toBe(422);
    expect(invalid.body.error).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { errors: [expect.objectContaining({ path: "publishedOn" })] },
    });
    expect((await request("GET", "nothing")).body.error.code).toBe("NOT_FOUND");
    expect((await request("GET", "posts?where=nope")).status).toBe(400);
    expect(
      (await request("GET", `posts?where=${encodeURIComponent('{"color":"red"}')}`)).body.error,
    ).toMatchObject({
      code: "BAD_REQUEST",
    });
    expect((await request("GET", "posts?populate=9")).status).toBe(400);
    expect((await request("PUT", "posts")).status).toBe(405);

    const unauthenticated = await t.fetch("/rest/v1/posts");
    expect(unauthenticated.status).toBe(401);
  });

  it("needs the token's permissions and stages", async () => {
    const t = newBackend();
    const { request } = await setupRest(t, ["content:read"], ["PUBLISHED"]);
    expect((await request("POST", "posts", { title: "x" })).status).toBe(403);
    expect((await request("GET", "posts?stage=DRAFT")).status).toBe(403);
    expect((await request("GET", "posts")).status).toBe(200);
  });

  it("describes the environment in an OpenAPI document", async () => {
    const t = newBackend();
    const { request } = await setupRest(t, ["content:read"], ["PUBLISHED"]);
    const doc = await request("GET", "openapi.json");
    expect(doc.status).toBe(200);
    expect(doc.body.openapi).toBe("3.1.0");
    expect(Object.keys(doc.body.paths)).toEqual(
      expect.arrayContaining(["/posts", "/posts/{id}", "/posts/{id}/publish", "/siteSettings"]),
    );
    expect(doc.body.components.schemas.PostFields.properties).toMatchObject({
      title: { type: "string" },
      publishedOn: { type: "string", format: "date" },
      rating: { type: "integer" },
    });
    expect(doc.body.servers[0].url).toMatch(/\/rest\/v1$/);
  });
});
