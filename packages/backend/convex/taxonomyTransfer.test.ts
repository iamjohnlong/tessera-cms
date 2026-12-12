import type { ModelDef } from "@tessera-cms/core";
import {
  type BundleEntry,
  type BundleTerm,
  mergeSchemas,
  orderTerms,
} from "@tessera-cms/importers";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  type Backend,
  changeSchema,
  field,
  newBackend,
  type SessionClient,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

const topics = { id: "tax_topics", apiId: "Topics", displayName: "Topics" };

const articleModel: ModelDef = {
  id: "mdl_article",
  apiId: "Article",
  pluralApiId: "Articles",
  displayName: "Article",
  kind: "model",
  titleFieldId: "fld_title",
  fields: [
    field({ id: "fld_title", apiId: "title", type: "string" }),
    field({
      id: "fld_topic",
      apiId: "topic",
      type: "taxonomy",
      filterable: true,
      config: { taxonomyId: "tax_topics" },
    }),
  ],
};

const pageModel: ModelDef = {
  id: "mdl_page",
  apiId: "Page",
  pluralApiId: "Pages",
  displayName: "Page",
  kind: "model",
  titleFieldId: "fld_ptitle",
  hierarchical: true,
  fields: [
    field({ id: "fld_ptitle", apiId: "title", type: "string" }),
    field({
      id: "fld_pslug",
      apiId: "slug",
      type: "slug",
      unique: true,
      filterable: true,
      config: { slugSourceFieldId: "fld_ptitle" },
    }),
  ],
};

/** Topics tech → web; an article tagged web; pages Docs → (Guides, Api), all published. */
async function seed(t: Backend) {
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createTaxonomy", taxonomy: topics },
    { op: "createModel", model: articleModel },
    { op: "createModel", model: pageModel },
  ]);
  const term = (apiId: string, parentId: string | null) =>
    owner.mutation(api.taxonomies.createTerm, {
      environmentId,
      taxonomyId: "tax_topics",
      parentId,
      name: apiId,
      apiId,
    });
  const tech = await term("tech", null);
  const web = await term("web", tech);
  const article = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Article",
    data: { title: "Signals", topic: "web" },
  });
  await owner.mutation(api.entries.publish, { entryId: article });
  const page = async (title: string, parentId: Id<"entries"> | null, index: number) => {
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Page",
      data: { title },
    });
    if (parentId) await owner.mutation(api.hierarchy.move, { entryId, parentId, index });
    await owner.mutation(api.entries.publish, { entryId });
    return entryId;
  };
  const docs = await page("Docs", null, 0);
  const guides = await page("Guides", docs, 0);
  // Api goes first among Docs' children.
  const apiPage = await page("Api", docs, 0);
  return { ...project, tech, web, article, docs, guides, apiPage };
}

/** The `@` index rows (subtree filters) of an entry's taxonomy values. */
async function withinRows(t: Backend, entryId: string) {
  const rows = await t.run((ctx) =>
    ctx.db
      .query("fieldIndex")
      .withIndex("by_entry", (q) =>
        q.eq("entryId", entryId as Id<"entries">).eq("stage", "PUBLISHED"),
      )
      .collect(),
  );
  return rows
    .map((row) => row.value)
    .filter((value): value is string => typeof value === "string" && value.startsWith("@"))
    .sort();
}

async function childTitles(
  owner: SessionClient,
  environmentId: Id<"environments">,
  parentId: Id<"entries"> | null,
) {
  const nodes = await owner.query(api.hierarchy.children, {
    environmentId,
    modelApiId: "Page",
    parentId,
    locale: "en",
  });
  return nodes.map((node) => ({ id: node.id, title: node.title, path: node.path }));
}

describe("taxonomies and hierarchies in bundles", { timeout: 30_000 }, () => {
  it("exports terms and places, and imports them with term and parent ids remapped", async () => {
    const t = newBackend();
    const { owner, environmentId, web, article, docs, guides, apiPage } = await seed(t);
    const call = async (secret: string, method: string, path: string, body?: unknown) => {
      const response = await t.fetch(`/management/v1/${path}`, {
        method,
        headers: { Authorization: `Bearer ${secret}`, "Content-Type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
      // biome-ignore lint/suspicious/noExplicitAny: test reads arbitrary JSON answers
      return { status: response.status, body: (await response.json()) as any };
    };
    const token = async (environment: Id<"environments">, permissions: string[]) =>
      (
        await owner.mutation(api.apiTokens.create, {
          environmentId: environment,
          name: "transfer",
          permissions,
          stages: ["DRAFT", "PUBLISHED"],
        })
      ).token;

    const reader = await token(environmentId, ["content:read"]);
    const header = (await call(reader, "GET", "export")).body;
    const entries: BundleEntry[] = (await call(reader, "GET", "export/entries?limit=100")).body
      .entries;
    const terms: BundleTerm[] = (await call(reader, "GET", "export/terms?limit=100")).body.terms;
    expect(terms.map((term) => [term.apiId, term.taxonomy, term.parent])).toEqual(
      expect.arrayContaining([
        ["tech", "Topics", null],
        ["web", "Topics", terms.find((term) => term.apiId === "tech")?.id],
      ]),
    );
    const exportedGuides = entries.find((entry) => entry.id === guides);
    expect(exportedGuides).toMatchObject({ parent: docs, position: 1 });
    expect(entries.find((entry) => entry.id === apiPage)).toMatchObject({
      parent: docs,
      position: 0,
    });
    expect(entries.find((entry) => entry.id === article)?.documents.PUBLISHED?.["*"]?.topic).toBe(
      web,
    );

    // The copy already has the Topics taxonomy with its own "web" term (another id).
    const copyId = await owner.mutation(api.projects.create, { name: "Copy", slug: "copy" });
    const [copy] = await owner.query(api.environments.listByProject, { projectId: copyId });
    if (!copy) throw new Error("copy has an environment");
    await changeSchema(owner, copy._id, [{ op: "createTaxonomy", taxonomy: topics }]);
    const ownWeb = await owner.mutation(api.taxonomies.createTerm, {
      environmentId: copy._id,
      taxonomyId: "tax_topics",
      parentId: null,
      name: "Web",
      apiId: "web",
    });
    const writer = await token(copy._id, [
      "content:read",
      "content:create",
      "content:update",
      "content:publish",
      "schema:write",
    ]);
    const live = (await call(writer, "GET", "schema")).body;
    const { ops, conflicts } = mergeSchemas(live.snapshot, header.snapshot);
    expect(conflicts).toEqual([]);
    expect(
      (
        await call(writer, "POST", "schema/apply", {
          baseSchemaVersion: live.schemaVersion,
          ops,
          title: "Import",
        })
      ).status,
    ).toBe(200);

    const source = "tessera:demo/main";
    const imported = await call(writer, "POST", "import/terms", {
      source,
      terms: orderTerms(terms),
    });
    expect(imported.body.map((result: { status: string }) => result.status)).toEqual([
      "created",
      "matched",
    ]);
    expect(imported.body[1].termId).toBe(ownWeb);
    // Again: nothing to do.
    expect(
      (await call(writer, "POST", "import/terms", { source, terms: orderTerms(terms) })).body.map(
        (result: { status: string }) => result.status,
      ),
    ).toEqual(["skipped", "skipped"]);

    const created = (
      await call(writer, "POST", "import/entries", { source, pass: "create", entries })
    ).body;
    expect(created.every((result: { status: string }) => result.status === "created")).toBe(true);
    const linked = (await call(writer, "POST", "import/entries", { source, pass: "link", entries }))
      .body;
    expect(linked.every((result: { status: string }) => result.status === "linked")).toBe(true);
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const newId = (oldId: string) =>
      created.find((result: { id: string }) => result.id === oldId).entryId as Id<"entries">;

    // The tag points at the copy's own "web", indexed with its new ancestor.
    const copiedArticle = await owner.query(api.entries.get, {
      entryId: newId(article),
      stage: "PUBLISHED",
      locale: "en",
    });
    expect(copiedArticle?.data.topic).toBe(ownWeb);
    expect(await withinRows(t, newId(article))).toEqual([`@${ownWeb}`]);

    // The tree is rebuilt: Docs at the top, Api before Guides, with paths.
    expect(await childTitles(owner, copy._id, null)).toEqual([
      { id: newId(docs), title: "Docs", path: "/docs" },
    ]);
    expect(await childTitles(owner, copy._id, newId(docs))).toEqual([
      { id: newId(apiPage), title: "Api", path: "/docs/api" },
      { id: newId(guides), title: "Guides", path: "/docs/guides" },
    ]);
  });
});

describe("environment clones", { timeout: 30_000 }, () => {
  it("copy taxonomy terms and the hierarchy, and deleting the clone purges its terms", async () => {
    const t = newBackend();
    const { owner, environmentId, tech, web, article, docs, guides, apiPage } = await seed(t);
    const { environmentId: staging } = await owner.mutation(api.environments.clone, {
      sourceEnvironmentId: environmentId,
      apiId: "staging",
      displayName: "Staging",
      includeContent: true,
      includeVersions: false,
      includeFreezes: false,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);

    // Terms keep their ids, which are scoped by environment: the clone's tags name its own terms.
    const stagingTerms = await owner.query(api.taxonomies.terms, {
      environmentId: staging,
      taxonomyId: "tax_topics",
    });
    expect(stagingTerms.map((term) => [term.id, term.apiId, term.parentId])).toEqual([
      [tech, "tech", null],
      [web, "web", tech],
    ]);
    const mapped = await t.run((ctx) =>
      ctx.db
        .query("importMappings")
        .withIndex("by_source", (q) => q.eq("environmentId", staging))
        .collect(),
    );
    const cloneOf = (id: string) => mapped.find((row) => row.sourceId === id)?.targetId as string;
    const clonedArticle = await owner.query(api.entries.get, {
      entryId: cloneOf(article) as Id<"entries">,
      stage: "PUBLISHED",
      locale: "en",
    });
    expect(clonedArticle?.data.topic).toBe(web);
    expect(await withinRows(t, cloneOf(article))).toEqual([`@${tech}`, `@${web}`].sort());
    // Renaming the clone's term leaves the source's alone.
    await owner.mutation(api.taxonomies.updateTerm, {
      environmentId: staging,
      termId: web,
      name: "Webby",
    });
    const sourceTerms = await owner.query(api.taxonomies.terms, {
      environmentId,
      taxonomyId: "tax_topics",
    });
    expect(sourceTerms.find((term) => term.id === web)?.name).toBe("web");

    expect(await childTitles(owner, staging, null)).toEqual([
      { id: cloneOf(docs), title: "Docs", path: "/docs" },
    ]);
    expect(await childTitles(owner, staging, cloneOf(docs) as Id<"entries">)).toEqual([
      { id: cloneOf(apiPage), title: "Api", path: "/docs/api" },
      { id: cloneOf(guides), title: "Guides", path: "/docs/guides" },
    ]);

    await owner.mutation(api.environments.remove, { environmentId: staging });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const left = await t.run(async (ctx) => ({
      taxonomies: await ctx.db
        .query("taxonomies")
        .withIndex("by_env_taxonomyId", (q) => q.eq("environmentId", staging))
        .collect(),
      terms: await ctx.db
        .query("taxonomyTerms")
        .withIndex("by_env_termId", (q) => q.eq("environmentId", staging))
        .collect(),
    }));
    expect(left).toEqual({ taxonomies: [], terms: [] });
    expect(
      await owner.query(api.taxonomies.terms, { environmentId, taxonomyId: "tax_topics" }),
    ).toHaveLength(2);
  });
});
