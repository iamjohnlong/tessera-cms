import { describe, expect, it } from "vitest";
import { changeSchema, errorCode, field, newBackend, postModel, setupProject } from "../test/setup";
import { api } from "./_generated/api";

const paragraph = (text: string) => ({ type: "paragraph", content: [{ type: "text", text }] });
const embed = (entryId: string) => ({ type: "embed", attrs: { entryId } });

async function setup(embedModels: string[]) {
  const t = newBackend();
  const project = await setupProject(t);
  const { owner, environmentId } = project;
  await changeSchema(owner, environmentId, [
    { op: "createModel", model: postModel },
    {
      op: "addField",
      modelId: postModel.id,
      field: field({
        id: "fld_content",
        apiId: "content",
        type: "richText",
        config: { allowedModelIds: embedModels },
      }),
    },
  ]);
  const create = (data: Record<string, unknown>) =>
    owner.mutation(api.entries.create, { environmentId, modelApiId: "Post", data });
  return { t, ...project, create };
}

describe("rich text embeds", () => {
  it("are refused when the field doesn't allow them or the entry isn't there", async () => {
    const plain = await setup([]);
    const target = await plain.create({ title: "Target" });
    expect(
      await errorCode(
        plain.create({ title: "A", content: { type: "doc", content: [embed(target)] } }),
      ),
    ).toBe("VALIDATION_FAILED");

    const embedding = await setup([postModel.id]);
    await expect(
      embedding.create({ title: "B", content: { type: "doc", content: [embed("nope")] } }),
    ).rejects.toMatchObject({
      data: { code: "VALIDATION_FAILED", details: { errors: [{ path: "content" }] } },
    });
  });

  it("resolve through GraphQL with html, markdown and the embedded entries", async () => {
    const { t, owner, environmentId, create } = await setup([postModel.id]);
    const target = await create({ title: "Embedded" });
    const missing = await create({ title: "Draft only" });
    const host = await create({
      title: "Host",
      content: {
        type: "doc",
        content: [
          { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Intro" }] },
          paragraph("Hello"),
          embed(target),
          embed(missing),
        ],
      },
    });
    await owner.mutation(api.entries.publish, { entryId: target });
    await owner.mutation(api.entries.publish, { entryId: host });

    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Site",
      permissions: ["content:read"],
      stages: ["PUBLISHED"],
    });
    const result = JSON.parse(
      await t.query(api.graphql.live, {
        token,
        query: `{ post(where: { slug: "host" }) {
          content { html markdown text references { __typename title } }
        } }`,
      }),
    );
    expect(result).toEqual({
      data: {
        post: {
          content: {
            html: "<h2>Intro</h2><p>Hello</p>",
            markdown: "## Intro\n\nHello",
            text: "Intro\n\nHello",
            references: [{ __typename: "Post", title: "Embedded" }],
          },
        },
      },
    });
  });
});

describe("entry pickers", () => {
  it("list recent drafts, match titles, and summarize ids in order", async () => {
    const { owner, environmentId, create } = await setup([]);
    const first = await create({ title: "Alpha release" });
    const second = await create({ title: "Beta notes" });
    const pick = (text: string) =>
      owner.query(api.entries.pick, {
        environmentId,
        modelIds: [postModel.id],
        locale: "en",
        text,
      });

    expect((await pick("")).map((entry) => entry.title)).toEqual(["Beta notes", "Alpha release"]);
    expect((await pick("alpha")).map((entry) => entry.id)).toEqual([first]);

    const summaries = await owner.query(api.entries.summaries, {
      environmentId,
      entryIds: [second, "missing", first],
      locale: "en",
    });
    expect(summaries.map((summary) => summary?.title ?? null)).toEqual([
      "Beta notes",
      null,
      "Alpha release",
    ]);
  });
});
