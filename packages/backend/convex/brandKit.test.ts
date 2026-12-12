import { mockModel } from "@convex-dev/agent";
import { type BrandKit, EMPTY_BRAND_KIT } from "@tessera-cms/core";
import { describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  newBackend,
  postModel,
  type SessionClient,
  setupProject,
} from "../test/setup";
import { api } from "./_generated/api";
import type { Id } from "./_generated/dataModel";

let model = mockModel({ content: [{ type: "text", text: "unused" }] });
vi.mock("./lib/ai", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./lib/ai")>()),
  aiModel: () => model,
}));

const answer = (output: unknown) => {
  model = mockModel({ content: [{ type: "text", text: JSON.stringify(output) }] });
};
/** What the mocked model was asked; its declared type doesn't say it records that. */
const asked = () => JSON.stringify("doGenerateCalls" in model ? model.doGenerateCalls : null);

const KIT: BrandKit = {
  ...EMPTY_BRAND_KIT,
  voice: "Warm and plain-spoken.",
  audience: "Small-business owners",
  bannedTerms: [{ term: "utilize", replacement: "use", reason: "plain words" }],
  preferredTerms: [{ use: "sign in", avoid: "login" }],
  rules: ["Address the reader as you."],
  checks: { ...EMPTY_BRAND_KIT.checks, noExclamationMarks: true },
  locales: [
    {
      locale: "de",
      voice: "Duze die Leser.",
      bannedTerms: [],
      preferredTerms: [],
      rules: [],
      checks: {},
    },
  ],
};

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
  ]);
  await project.owner.mutation(api.environments.updateLocales, {
    environmentId: project.environmentId,
    defaultLocale: "en",
    locales: [
      { code: "en", displayName: "English", fallbacks: [] },
      { code: "de", displayName: "German", fallbacks: ["en"] },
    ],
  });
  const save = (kit: BrandKit, client: SessionClient = project.owner) =>
    client.mutation(api.brandKit.save, { environmentId: project.environmentId, kit });
  return { t, ...project, save };
}

describe("brand kit", () => {
  it("is read by content readers, saved with settings:write, trimmed and validated", async () => {
    const { t, owner, projectId, environmentId, save } = await setup();
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const editor = await addMember(t, projectId, "editor", "editor");
    expect(await viewer.query(api.brandKit.get, { environmentId })).toEqual(EMPTY_BRAND_KIT);
    expect(await errorCode(save(KIT, editor))).toBe("FORBIDDEN");
    const twice = { ...KIT, bannedTerms: [{ term: "Utilize" }, { term: " utilize " }] };
    expect(await errorCode(save(twice))).toBe("VALIDATION_FAILED");
    const french = {
      ...KIT,
      locales: KIT.locales.map((override) => ({ ...override, locale: "fr" })),
    };
    expect(await errorCode(save(french))).toBe("VALIDATION_FAILED");

    await save({
      ...KIT,
      voice: "  Warm and plain-spoken.  ",
      dos: [" Be specific ", ""],
      bannedTerms: [...KIT.bannedTerms, { term: " ", replacement: "x" }],
      preferredTerms: [...KIT.preferredTerms, { use: "", avoid: "" }],
    });
    expect(await viewer.query(api.brandKit.get, { environmentId })).toEqual({
      ...KIT,
      dos: ["Be specific"],
    });
    // Saving twice updates the one kit.
    await save(KIT);
    expect(await owner.query(api.brandKit.get, { environmentId })).toEqual(KIT);
  });
});

describe("AI follows the brand kit", () => {
  it("puts the kit, with the locale's override, in AI Assist's instructions", async () => {
    const { owner, environmentId, save } = await setup();
    await save(KIT);
    answer({ value: "Schreib uns" });
    await owner.action(api.assist.suggest, {
      environmentId,
      modelApiId: "Post",
      fieldApiId: "title",
      action: "improve",
      value: "Kontakt",
      context: {},
      language: "German",
      locale: "de",
    });
    const prompt = asked();
    expect(prompt).toContain("Warm and plain-spoken.\\nDuze die Leser.");
    expect(prompt).toContain('\\"utilize\\": write \\"use\\" instead (plain words)');
    expect(prompt).toContain('write \\"sign in\\", not \\"login\\"');
    expect(prompt).toContain("Address the reader as you.");
    expect(prompt).toContain("exclamation marks");
  });

  it("leaves the instructions alone when the kit is empty", async () => {
    const { owner, environmentId } = await setup();
    answer({ value: "A title" });
    await owner.action(api.assist.suggest, {
      environmentId,
      modelApiId: "Post",
      fieldApiId: "title",
      action: "improve",
      value: "Title",
      context: {},
    });
    expect(asked()).not.toContain("brand kit");
  });

  it("gives the Copilot the kit for what it writes into entries", async () => {
    vi.useFakeTimers();
    try {
      const { t, owner, environmentId, save } = await setup();
      await save(KIT);
      model = mockModel({ contentSteps: [[{ type: "text", text: "Done." }]] });
      await owner.mutation(api.copilot.send, { environmentId, prompt: "Hi", pageTools: [] });
      await t.finishAllScheduledFunctions(vi.runAllTimers);
      expect(asked()).toContain("When you write content into an entry's fields");
      expect(asked()).toContain("Warm and plain-spoken.");
    } finally {
      vi.useRealTimers();
    }
  });
});

describe("Check with AI", () => {
  it("returns the suggestions whose quote is in the text, for people who can write", async () => {
    const { t, owner, projectId, environmentId, save } = await setup();
    const check = (client: SessionClient) =>
      client.action(api.brandKit.checkWithAi, {
        environmentId,
        locale: "en",
        texts: [{ path: "body", label: "Body", text: "Users should contact support." }],
      });
    expect(await errorCode(check(owner))).toBe("VALIDATION_FAILED");
    await save(KIT);
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(await errorCode(check(viewer))).toBe("FORBIDDEN");
    answer({
      issues: [
        {
          path: "body",
          quote: "Users should contact",
          message: "Address the reader as you.",
          suggestion: "You can contact",
        },
        { path: "body", quote: "not in the text", message: "x", suggestion: "y" },
      ],
    });
    expect(await check(owner)).toEqual([
      {
        path: "body",
        quote: "Users should contact",
        message: "Address the reader as you.",
        suggestion: "You can contact",
      },
    ]);
    expect(asked()).toContain("Address the reader as you.");
  });
});

describe("publishing", () => {
  async function entry(owner: SessionClient, environmentId: Id<"environments">) {
    return await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Post",
      data: { title: "We utilize Tessera", body: "Login now!" },
    });
  }

  it("isn't blocked by brand issues by default", async () => {
    const { owner, environmentId, save } = await setup();
    await save(KIT);
    const entryId = await entry(owner, environmentId);
    await owner.mutation(api.entries.publish, { entryId });
  });

  it("refuses banned terms when the kit blocks publishing on them", async () => {
    const { owner, environmentId, save } = await setup();
    await save({ ...KIT, blockPublishOnBannedTerms: true });
    const entryId = await entry(owner, environmentId);
    const error = await owner.mutation(api.entries.publish, { entryId }).catch((caught) => caught);
    expect(error.data).toMatchObject({
      code: "VALIDATION_FAILED",
      details: {
        locale: "en",
        // Only the banned term: preferred terms and checks never block.
        errors: [{ path: "title", code: "bannedTerm" }],
      },
    });
    await owner.mutation(api.entries.update, {
      entryId,
      locale: "en",
      data: { title: "We use Tessera" },
    });
    await owner.mutation(api.entries.publish, { entryId });
  });
});
