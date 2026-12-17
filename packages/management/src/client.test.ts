import { applyOps, type SchemaOp, type SchemaSnapshot } from "@tessera-cms/core";
import { describe, expect, it, vi } from "vitest";
import { blogSnapshot } from "../../core/src/__fixtures__/blog";
import { ManagementClient } from "./client";
import { ApiError } from "./http";
import { defineModel } from "./index";

/** A `fetch` answering every request with `status` and `body`, recording the requests. */
function fakeFetch(status: number, body: unknown) {
  return vi.fn(
    async (_url: string | URL | Request, _init?: RequestInit) =>
      new Response(JSON.stringify(body), { status }),
  );
}

describe("ManagementClient", () => {
  it("sends the token and body to the REST path and returns the answer", async () => {
    const fetch = fakeFetch(200, { token: "tsr_new", apiToken: { id: "t1", name: "Site" } });
    const client = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch,
    });
    const created = await client.tokens.create({
      name: "Site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
      ipAllowlist: ["203.0.113.0/24"],
    });
    expect(created.token).toBe("tsr_new");
    const [url, init] = fetch.mock.calls[0] ?? [];
    expect(String(url)).toBe("https://demo.convex.site/management/v1/tokens");
    expect(init?.method).toBe("POST");
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer tsr_ci");
    expect(JSON.parse(String(init?.body))).toMatchObject({ ipAllowlist: ["203.0.113.0/24"] });
  });

  it("throws REST refusals as ApiErrors with the API's code", async () => {
    const fetch = fakeFetch(403, {
      error: { code: "IP_NOT_ALLOWED", message: "This token can't be used from 192.0.2.1" },
    });
    const client = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch,
    });
    const error = await client.schema.get().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 403, code: "IP_NOT_ALLOWED" });
  });

  it("throws GraphQL errors, refused requests included, with their code", async () => {
    const refused = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_bad",
      fetch: fakeFetch(401, {
        errors: [
          { message: "Invalid or expired API token", extensions: { code: "UNAUTHENTICATED" } },
        ],
      }),
    });
    await expect(refused.graphql("{ viewer { project } }")).rejects.toMatchObject({
      status: 401,
      code: "UNAUTHENTICATED",
    });
    const partial = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch: fakeFetch(200, {
        data: null,
        errors: [
          {
            message: "The schema changed since this plan was made",
            extensions: { code: "STALE_CHANGESET", details: { schemaVersion: 3 } },
          },
        ],
      }),
    });
    await expect(partial.graphql("mutation { applySchema }")).rejects.toMatchObject({
      code: "STALE_CHANGESET",
      details: { schemaVersion: 3 },
    });
    const ok = new ManagementClient({
      url: "https://demo.convex.site",
      token: "tsr_ci",
      fetch: fakeFetch(200, { data: { viewer: { project: "demo" } } }),
    });
    expect(await ok.graphql("{ viewer { project } }")).toEqual({ viewer: { project: "demo" } });
  });
});

/**
 * A deployment holding `snapshot`: GET schema answers it, POST schema/apply applies the ops the
 * way the server does and moves the version on. `applied` records each apply body.
 */
function fakeDeployment(snapshot: SchemaSnapshot) {
  const state = { snapshot, schemaVersion: 7 };
  const applied: { baseSchemaVersion: number; ops: SchemaOp[]; title: string }[] = [];
  const fetch = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const path = new URL(String(url)).pathname;
    if (path === "/management/v1/schema" && (init?.method ?? "GET") === "GET") {
      return Response.json({ project: "demo", environment: "main", ...state });
    }
    if (path === "/management/v1/schema/apply" && init?.method === "POST") {
      const body = JSON.parse(String(init.body));
      applied.push(body);
      state.snapshot = applyOps(state.snapshot, body.ops);
      state.schemaVersion += 1;
      return Response.json({
        changesetId: `chg_${applied.length}`,
        schemaVersion: state.schemaVersion,
      });
    }
    return Response.json({ error: { code: "NOT_FOUND", message: path } }, { status: 404 });
  });
  const client = new ManagementClient({ url: "https://demo.convex.site", token: "tsr_ci", fetch });
  return { client, applied, state };
}

/** A résumé singleton with a role component, and a field added to the live Author model. */
const resumeConfig = {
  models: [
    defineModel({
      apiId: "Resume",
      kind: "singleton",
      fields: [
        { apiId: "name", type: "string", required: true },
        { apiId: "roles", type: "component", list: true, components: ["ResumeRole"] },
        // Seo is live and not in the config: it can still be named.
        { apiId: "seo", type: "component", components: ["Seo"] },
      ],
    }),
    defineModel({
      apiId: "ResumeRole",
      kind: "component",
      fields: [{ apiId: "company", type: "string" }],
    }),
    defineModel({ apiId: "Author", titleField: "name", fields: [{ apiId: "bio", type: "text" }] }),
  ],
};

describe("schema.plan and schema.applyConfig", () => {
  it("plans only what the live schema lacks, with field defaults, and keeps what isn't declared", async () => {
    const { client } = fakeDeployment(blogSnapshot);
    const plan = await client.schema.plan(resumeConfig);
    expect(plan.baseSchemaVersion).toBe(7);
    expect(plan.destructive).toEqual([]);
    expect(plan.ops.map((op) => op.op)).toEqual(["createModel", "createModel", "addField"]);
    const [resume, role, bio] = plan.ops;
    if (resume?.op !== "createModel" || role?.op !== "createModel" || bio?.op !== "addField") {
      throw new Error("unexpected ops");
    }
    expect(resume.model).toMatchObject({
      apiId: "Resume",
      pluralApiId: "Resumes",
      kind: "singleton",
    });
    expect(resume.model.id).toMatch(/^mdl_[a-z0-9]{12}$/);
    expect(resume.model.fields[0]).toMatchObject({
      apiId: "name",
      displayName: "Name",
      required: true,
      list: false,
      unique: false,
      localized: false,
      filterable: false,
      searchable: false,
      visibility: "readWrite",
    });
    expect(resume.model.fields[1]?.config).toEqual({ allowedComponentIds: [role.model.id] });
    expect(resume.model.fields[2]?.config).toEqual({ allowedComponentIds: ["mdl_seo"] });
    // Author's live `name` and `email` stay, and the new field goes after them.
    expect(bio).toMatchObject({ modelId: "mdl_author", field: { apiId: "bio", type: "text" } });
  });

  it("sends nothing when there is nothing to change, and a second run plans nothing", async () => {
    const { client, applied, state } = fakeDeployment(blogSnapshot);
    const first = await client.schema.applyConfig(resumeConfig, { title: "Résumé" });
    expect(first).toMatchObject({ changesetId: "chg_1", schemaVersion: 8 });
    expect(applied).toHaveLength(1);
    expect(applied[0]).toMatchObject({
      baseSchemaVersion: 7,
      title: "Résumé",
      confirmDestructive: false,
    });
    expect(state.snapshot.models.map((model) => model.apiId)).toEqual(
      expect.arrayContaining(["Post", "Author", "Seo", "Resume", "ResumeRole"]),
    );

    expect((await client.schema.plan(resumeConfig)).ops).toEqual([]);
    const second = await client.schema.applyConfig(resumeConfig);
    expect(second).toEqual({ changesetId: null, schemaVersion: 8, ops: [] });
    expect(applied).toHaveLength(1);
  });
});
