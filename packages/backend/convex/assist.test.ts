import { mockModel } from "@convex-dev/agent";
import { describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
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

async function setup() {
  const t = newBackend();
  const project = await setupProject(t);
  await changeSchema(project.owner, project.environmentId, [
    { op: "createModel", model: postModel },
    {
      op: "updateField",
      modelId: postModel.id,
      fieldId: "fld_title",
      patch: { validations: { maxLength: 20 } },
    },
  ]);
  return { t, ...project };
}

describe("AI Assist", () => {
  it("suggests a value that fits the field: one line, unquoted, within its length", async () => {
    const { owner, environmentId } = await setup();
    model = mockModel({
      content: [
        {
          type: "text",
          text: JSON.stringify({ value: "Launching Tessera:\nthe open headless CMS" }),
        },
      ],
    });
    const suggestion = await owner.action(api.assist.suggest, {
      environmentId,
      modelApiId: "Post",
      fieldApiId: "title",
      action: "improve",
      value: "Tessera is here",
      context: { Body: "Tessera is an open-source headless CMS." },
    });
    expect(suggestion).toBe("Launching Tessera:");
    // The model saw the field, the action and the entry.
    // The mock records what it was asked; its declared type doesn't say so.
    const prompt = JSON.stringify("doGenerateCalls" in model ? model.doGenerateCalls : null);
    expect(prompt).toContain("Stay under 20 characters");
    expect(prompt).toContain("Rewrite the current value");
    expect(prompt).toContain("Tessera is an open-source headless CMS.");
  });

  it("asks for a shorter value than the current one when shortening", async () => {
    const { owner, environmentId } = await setup();
    model = mockModel({ content: [{ type: "text", text: JSON.stringify({ value: "Short" }) }] });
    await owner.action(api.assist.suggest, {
      environmentId,
      modelApiId: "Post",
      fieldApiId: "body",
      action: "shorten",
      value: "x".repeat(40),
      context: {},
    });
    const prompt = JSON.stringify("doGenerateCalls" in model ? model.doGenerateCalls : null);
    expect(prompt).toContain("Stay under 30 characters");
  });

  it("is for people who can write content, on text fields", async () => {
    const { t, owner, projectId, environmentId } = await setup();
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    const ask = (client: typeof owner, fieldApiId: string) =>
      client.action(api.assist.suggest, {
        environmentId,
        modelApiId: "Post",
        fieldApiId,
        action: "improve",
        value: "x",
        context: {},
      });
    expect(await errorCode(ask(viewer, "title"))).toBe("FORBIDDEN");
    expect(await errorCode(ask(owner, "rating"))).toBe("VALIDATION_FAILED");
  });
});
