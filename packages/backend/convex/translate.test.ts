import { mockModel } from "@convex-dev/agent";
import { EMPTY_BRAND_KIT } from "@tessera-cms/core";
import { describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";

let model = mockModel({ content: [{ type: "text", text: "unused" }] });
vi.mock("./lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/ai")>()),
  aiModel: () => model,
}));

const answer = (translations: { id: string; text: string }[]) => {
  model = mockModel({ content: [{ type: "text", text: JSON.stringify({ translations }) }] });
};
/** What the mocked model was asked; its declared type doesn't say it records that. */
const prompt = () => JSON.stringify("doGenerateCalls" in model ? model.doGenerateCalls : null);

const body = {
  type: "doc",
  content: [
    {
      type: "paragraph",
      content: [
        { type: "text", text: "Tessera is a " },
        { type: "text", text: "headless CMS", marks: [{ type: "bold" }] },
        { type: "text", text: " for teams." },
      ],
    },
    { type: "codeBlock", attrs: { language: null }, content: [{ type: "text", text: "pnpm dev" }] },
    {
      type: "bulletList",
      content: [
        {
          type: "listItem",
          content: [{ type: "paragraph", content: [{ type: "text", text: "Fast" }] }],
        },
      ],
    },
  ],
};

async function setup() {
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
        localized: true,
        description: "The article.",
      }),
    },
  ]);
  await owner.mutation(api.environments.updateLocales, {
    environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  await owner.mutation(api.localization.saveGlossary, {
    environmentId,
    glossary: {
      terms: [
        { term: "headless CMS", translations: { de: "Headless-CMS" } },
        { term: "Unused term", translations: { de: "Nie" } },
      ],
      doNotTranslate: ["Tessera"],
    },
  });
  // The voice comes from the brand kit, with German's override.
  await owner.mutation(api.brandKit.save, {
    environmentId,
    kit: {
      ...EMPTY_BRAND_KIT,
      voice: "Friendly and direct.",
      locales: [
        {
          locale: "de",
          voice: "Use the informal du.",
          bannedTerms: [{ term: "Kunde", replacement: "Mitglied" }],
          preferredTerms: [],
          rules: [],
          checks: {},
        },
      ],
    },
  });
  const entryId = await owner.mutation(api.entries.create, {
    environmentId,
    modelApiId: "Post",
    data: { title: "Meet Tessera", content: body },
  });
  return { t, ...project, entryId };
}

describe("AI translation", () => {
  it("follows the glossary and voice, and keeps rich text's structure", async () => {
    const { owner, entryId } = await setup();
    answer([
      { id: "title", text: "Lerne Tessera kennen" },
      { id: "content.0.0", text: "Tessera ist ein" },
      { id: "content.0.1", text: "Headless-CMS" },
      { id: "content.0.2", text: "für Teams." },
      { id: "content.1.0", text: "Schnell" },
    ]);
    const result = await owner.action(api.translate.fields, {
      entryId,
      sourceLocale: "en",
      targetLocale: "de",
      fieldApiIds: ["title", "content"],
    });

    const asked = prompt();
    expect(asked).toContain("from English into German");
    expect(asked).toContain('\\"headless CMS\\" → \\"Headless-CMS\\"');
    expect(asked).toContain("Tessera");
    expect(asked).toContain("Friendly and direct.\\nUse the informal du.");
    expect(asked).toContain('\\"Kunde\\": write \\"Mitglied\\" instead');
    expect(asked).toContain("The article.");
    // Terms the text doesn't use, and code, aren't sent.
    expect(asked).not.toContain("Unused term");
    expect(asked).not.toContain("pnpm dev");

    expect(result).toEqual([
      { apiId: "title", source: "Meet Tessera", suggestion: "Lerne Tessera kennen" },
      {
        apiId: "content",
        source: body,
        suggestion: {
          type: "doc",
          content: [
            {
              type: "paragraph",
              content: [
                // The source's spaces between the pieces stay.
                { type: "text", text: "Tessera ist ein " },
                { type: "text", text: "Headless-CMS", marks: [{ type: "bold" }] },
                { type: "text", text: " für Teams." },
              ],
            },
            body.content[1],
            {
              type: "bulletList",
              content: [
                {
                  type: "listItem",
                  content: [{ type: "paragraph", content: [{ type: "text", text: "Schnell" }] }],
                },
              ],
            },
          ],
        },
      },
    ]);
  });

  it("suggests nothing for a field the model left out", async () => {
    const { owner, entryId } = await setup();
    answer([{ id: "title", text: "Lerne Tessera kennen" }]);
    const result = await owner.action(api.translate.fields, {
      entryId,
      sourceLocale: "en",
      targetLocale: "de",
      fieldApiIds: ["content"],
    });
    expect(result).toEqual([{ apiId: "content", source: body, suggestion: null }]);
  });

  it("is for people who can write content, on localized text fields", async () => {
    const { t, owner, projectId, entryId } = await setup();
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const translate = (client: typeof owner, fieldApiIds: string[], targetLocale = "de") =>
      client.action(api.translate.fields, {
        entryId,
        sourceLocale: "en",
        targetLocale,
        fieldApiIds,
      });
    expect(await errorCode(translate(viewer, ["title"]))).toBe("FORBIDDEN");
    // `body` is shared by every locale; `rating` isn't text.
    expect(await errorCode(translate(owner, ["body"]))).toBe("VALIDATION_FAILED");
    expect(await errorCode(translate(owner, ["missing"]))).toBe("NOT_FOUND");
    expect(await errorCode(translate(owner, ["title"], "fr"))).toBe("VALIDATION_FAILED");
    expect(await errorCode(translate(owner, ["title"], "en"))).toBe("VALIDATION_FAILED");
  });
});

describe("glossary", () => {
  it("is edited with settings:write, trimmed, and refuses duplicates and unknown locales", async () => {
    const { t, owner, projectId, environmentId } = await setup();
    const editor = await addMember(t, projectId, "editor", "editor");
    const save = (
      client: typeof owner,
      terms: { term: string; translations: Record<string, string> }[],
    ) =>
      client.mutation(api.localization.saveGlossary, {
        environmentId,
        glossary: { terms, doNotTranslate: ["Tessera", "tessera", " "] },
      });
    expect(await errorCode(save(editor, []))).toBe("FORBIDDEN");
    expect(
      await errorCode(
        save(owner, [
          { term: "CMS", translations: {} },
          { term: " cms ", translations: {} },
        ]),
      ),
    ).toBe("VALIDATION_FAILED");
    expect(await errorCode(save(owner, [{ term: "CMS", translations: { fr: "SGC" } }]))).toBe(
      "VALIDATION_FAILED",
    );

    await save(owner, [{ term: " Entry ", translations: { de: " Eintrag ", en: "" } }]);
    // Editors read it: translation uses it on their behalf.
    expect(await editor.query(api.localization.glossary, { environmentId })).toEqual({
      terms: [{ term: "Entry", translations: { de: "Eintrag" } }],
      doNotTranslate: ["Tessera"],
    });
  });
});

describe("locale status", () => {
  it("tells published, changed, draft and missing locales apart", async () => {
    const { owner, entryId } = await setup();
    const status = async () =>
      Object.fromEntries(
        (await owner.query(api.localization.localeStatus, { entryId })).map((row) => [
          row.locale,
          row.status,
        ]),
      );
    expect(await status()).toEqual({ en: "draft", de: "missing" });

    await owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: { title: "Lerne Tessera kennen" },
    });
    await owner.mutation(api.entries.publish, { entryId, locales: ["en"] });
    expect(await status()).toEqual({ en: "published", de: "draft" });

    await owner.mutation(api.entries.publish, { entryId, locales: ["de"] });
    await owner.mutation(api.entries.update, { entryId, locale: "de", data: { title: "Neu" } });
    // German has its own title; its content still falls back to English.
    const german = (await owner.query(api.localization.localeStatus, { entryId })).find(
      (row) => row.locale === "de",
    );
    expect(german?.translated).toEqual(["title"]);
    expect(await status()).toEqual({ en: "published", de: "changed" });

    // A shared field is part of every locale's publish.
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { rating: 5 } });
    expect(await status()).toEqual({ en: "changed", de: "changed" });

    await owner.mutation(api.entries.unpublish, { entryId, locales: ["de"] });
    expect(await status()).toEqual({ en: "changed", de: "draft" });
  });
});

describe("copy to locales", () => {
  async function withFrench() {
    const project = await setup();
    const { owner, environmentId, entryId } = project;
    await owner.mutation(api.environments.updateLocales, {
      environmentId,
      defaultLocale: "en",
      locales: [
        { code: "en", displayName: "English", fallbacks: [] },
        { code: "de", displayName: "German", fallbacks: ["en"] },
        { code: "fr", displayName: "French", fallbacks: [] },
      ],
    });
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "de",
      data: { title: "Eigener Titel" },
    });
    const read = async (locale: string) =>
      (await owner.query(api.entries.get, { entryId, stage: "DRAFT", locale }))?.data;
    const copy = (mode: "fill" | "overwrite", fieldApiIds = ["title", "content"]) =>
      owner.mutation(api.localization.copyToLocales, { entryId, fieldApiIds, mode });
    return { ...project, read, copy };
  }

  it("fills only empty values by default, keeping rich text as it is", async () => {
    const { read, copy } = await withFrench();
    expect(await copy("fill")).toEqual([
      { locale: "de", fields: ["content"] },
      { locale: "fr", fields: ["title", "content"] },
    ]);
    expect(await read("de")).toMatchObject({ title: "Eigener Titel", content: body });
    // French has no fallbacks: these are its own values now.
    expect(await read("fr")).toMatchObject({ title: "Meet Tessera", content: body });
  });

  it("overwrites existing values when asked", async () => {
    const { owner, entryId, read, copy } = await withFrench();
    await copy("overwrite", ["title"]);
    expect((await read("de"))?.title).toBe("Meet Tessera");
    const status = await owner.query(api.localization.localeStatus, { entryId });
    expect(status.find((row) => row.locale === "fr")?.translated).toEqual(["title"]);
  });

  it("is for people who can write content, on localized fields, into other locales", async () => {
    const { t, owner, projectId, entryId } = await withFrench();
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const copy = (client: typeof owner, fieldApiIds: string[], locales?: string[]) =>
      client.mutation(api.localization.copyToLocales, {
        entryId,
        fieldApiIds,
        mode: "overwrite",
        ...(locales ? { locales } : {}),
      });
    expect(await errorCode(copy(viewer, ["title"]))).toBe("FORBIDDEN");
    expect(await errorCode(copy(owner, ["body"]))).toBe("VALIDATION_FAILED");
    expect(await errorCode(copy(owner, ["missing"]))).toBe("NOT_FOUND");
    expect(await errorCode(copy(owner, ["title"], ["en"]))).toBe("VALIDATION_FAILED");
    expect(await errorCode(copy(owner, ["title"], ["es"]))).toBe("VALIDATION_FAILED");
  });
});
