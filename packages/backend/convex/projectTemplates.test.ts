import { PROJECT_TEMPLATES } from "@tessera-cms/core";
import { describe, expect, it } from "vitest";
import { errorCode, newBackend, type SessionClient, signUp } from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

async function owner() {
  const t = newBackend();
  const client = await signUp(t, "owner");
  await client.mutation(api.instance.ensureMember, {});
  return { t, client };
}

async function mainEnvironment(client: SessionClient, projectId: Id<"projects">) {
  const [environment] = await client.query(api.environments.listByProject, { projectId });
  if (!environment) throw new Error("project has no environment");
  return environment;
}

describe("projects.create with a starter template", () => {
  it("applies the Blog schema as one changeset and creates its sample entries", async () => {
    const { t, client } = await owner();
    const projectId = await client.mutation(api.projects.create, {
      name: "Blog",
      slug: "blog",
      template: { id: "blog", sampleContent: true },
    });
    const environment = await mainEnvironment(client, projectId);
    expect(environment.schemaVersion).toBe(1);
    const changesets = await client.query(api.changesets.list, {
      environmentId: environment._id,
    });
    expect(changesets).toHaveLength(1);
    expect(changesets[0]).toMatchObject({ status: "applied", source: "ui" });

    const { snapshot } = await client.query(api.models.getSnapshot, {
      environmentId: environment._id,
    });
    expect(snapshot.models.map((model) => model.apiId).sort()).toEqual([
      "Author",
      "Post",
      "Seo",
      "SiteSettings",
    ]);

    const published = await client.query(api.entries.list, {
      environmentId: environment._id,
      modelApiId: "Post",
      stage: "PUBLISHED",
      locale: "en",
      paginationOpts: { numItems: 10, cursor: null },
    });
    // Two of the three sample posts are published; the third stays a draft.
    expect(published.page.map((entry) => entry.data.slug).sort()).toEqual([
      "hello-world",
      "modeling-content-with-components",
    ]);
    const drafts = await client.query(api.entries.list, {
      environmentId: environment._id,
      modelApiId: "Post",
      stage: "DRAFT",
      locale: "en",
      paginationOpts: { numItems: 10, cursor: null },
    });
    expect(drafts.page).toHaveLength(3);

    // Sample references point at the entries created for the samples they name.
    const hello = published.page.find((entry) => entry.data.slug === "hello-world");
    const author = await client.query(api.entries.get, {
      entryId: hello?.data.author as Id<"entries">,
      stage: "PUBLISHED",
      locale: "en",
    });
    expect(author?.data.name).toBe("Ada Lovelace");
    const references = await t.run((ctx) => ctx.db.query("entryReferences").collect());
    expect(references.length).toBeGreaterThan(0);
  });

  it("creates the schema only when sample content is off", async () => {
    const { t, client } = await owner();
    const projectId = await client.mutation(api.projects.create, {
      name: "Shop",
      slug: "shop",
      template: { id: "ecommerce", sampleContent: false },
    });
    const environment = await mainEnvironment(client, projectId);
    expect(environment.schemaVersion).toBe(1);
    const entries = await t.run((ctx) => ctx.db.query("entries").collect());
    expect(entries).toHaveLength(0);
  });

  it("leaves the schema empty for Blank", async () => {
    const { client } = await owner();
    const projectId = await client.mutation(api.projects.create, {
      name: "Empty",
      slug: "empty",
      template: { id: "blank", sampleContent: true },
    });
    const environment = await mainEnvironment(client, projectId);
    expect(environment.schemaVersion).toBe(0);
  });

  it("rejects an unknown template without creating the project", async () => {
    const { t, client } = await owner();
    expect(
      await errorCode(
        client.mutation(api.projects.create, {
          name: "Nope",
          slug: "nope",
          template: { id: "wiki", sampleContent: false },
        }),
      ),
    ).toBe("VALIDATION_FAILED");
    const projects = await t.run((ctx) => ctx.db.query("projects").collect());
    expect(projects).toHaveLength(0);
  });

  it.each(PROJECT_TEMPLATES.filter((template) => template.id !== "blank"))(
    "creates $name with every sample entry",
    async (template) => {
      const { t, client } = await owner();
      const projectId = await client.mutation(api.projects.create, {
        name: template.name,
        slug: template.id.toLowerCase(),
        template: { id: template.id, sampleContent: true },
      });
      const environment = await mainEnvironment(client, projectId);
      const entries = await t.run((ctx) =>
        ctx.db
          .query("entries")
          .filter((q) => q.eq(q.field("environmentId"), environment._id))
          .collect(),
      );
      expect(entries).toHaveLength(template.samples.length);
      const published = entries.filter((entry) => entry.revision > 0);
      expect(published).toHaveLength(template.samples.filter((sample) => sample.publish).length);
    },
  );
});
