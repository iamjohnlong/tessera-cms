import type { ModelDef } from "@tessera-cms/core";
import { ConvexError } from "convex/values";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  addMember,
  changeSchema,
  errorCode,
  field,
  newBackend,
  postModel,
  setupProject,
} from "../test/setup";
import { api, internal } from "./_generated/api";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

/** An event listing: `endDate` is required for events, `videoUrl` only shows for videos. */
const eventModel: ModelDef = {
  id: "mdl_event",
  apiId: "Event",
  pluralApiId: "Events",
  displayName: "Event",
  kind: "model",
  titleFieldId: "fld_ev_title",
  fields: [
    field({ id: "fld_ev_title", apiId: "title", type: "string", required: true }),
    field({ id: "fld_ev_kind", apiId: "kind", type: "string" }),
    field({ id: "fld_ev_is_event", apiId: "isEvent", type: "boolean" }),
    field({
      id: "fld_ev_end",
      apiId: "endDate",
      type: "date",
      config: {
        requiredWhen: {
          match: "all",
          rules: [{ fieldId: "fld_ev_is_event", op: "eq", value: true }],
        },
      },
    }),
    field({
      id: "fld_ev_video",
      apiId: "videoUrl",
      type: "url",
      required: true,
      config: {
        showWhen: { match: "all", rules: [{ fieldId: "fld_ev_kind", op: "eq", value: "video" }] },
      },
    }),
  ],
};

const errorData = (error: unknown) => (error instanceof ConvexError ? error.data : error);

describe("conditional fields", () => {
  it("requires a field at publish time only while its requiredWhen holds", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: eventModel }]);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Event",
      data: { title: "Launch", isEvent: true },
    });
    const refused = await owner.mutation(api.entries.publish, { entryId }).catch(errorData);
    expect(refused).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { errors: [{ path: "endDate", code: "required" }] },
    });

    // Not an event: endDate isn't required; videoUrl is required but hidden (kind isn't video).
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { isEvent: false } });
    await owner.mutation(api.entries.publish, { entryId });

    // Shown again, videoUrl is required.
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { kind: "video" } });
    const hidden = await owner.mutation(api.entries.publish, { entryId }).catch(errorData);
    expect(hidden).toMatchObject({
      code: "VALIDATION_FAILED",
      details: { errors: [{ path: "videoUrl", code: "required" }] },
    });
  });

  it("returns hidden fields' values as stored", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: eventModel }]);
    const entryId = await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Event",
      data: { title: "Talk", kind: "video", videoUrl: "https://v.example/1" },
    });
    await owner.mutation(api.entries.update, { entryId, locale: "en", data: { kind: "talk" } });
    await owner.mutation(api.entries.publish, { entryId });
    const entry = await owner.query(api.entries.get, { entryId, stage: "PUBLISHED", locale: "en" });
    expect(entry?.data.videoUrl).toBe("https://v.example/1");
  });
});

describe("schema import", () => {
  it("proposes a starter template's models as a draft changeset, renaming conflicts", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const { changesetId, items } = await owner.mutation(api.schemaImport.propose, {
      environmentId,
      source: { template: "blog" },
      items: ["Post", "Author"],
      resolutions: {},
    });
    expect(items).toContainEqual(
      expect.objectContaining({ apiId: "Post", action: "rename", targetApiId: "Post2" }),
    );
    expect(items).toContainEqual(
      expect.objectContaining({ apiId: "Seo", action: "create", dependency: true }),
    );
    const drafts = await owner.query(api.changesets.list, { environmentId, status: "draft" });
    expect(drafts.map((draft) => [draft._id, draft.source, draft.title])).toEqual([
      [changesetId, "ui", "Import Post, Author from the Blog template"],
    ]);
    // Nothing changes until it's applied.
    const before = await owner.query(api.models.getSnapshot, { environmentId });
    expect(before.snapshot.models.map((model) => model.apiId)).toEqual(["Post"]);
    await owner.mutation(api.changesets.apply, { changesetId, confirmDestructive: false });
    const after = await owner.query(api.models.getSnapshot, { environmentId });
    expect(after.snapshot.models.map((model) => model.apiId).sort()).toEqual([
      "Author",
      "Post",
      "Post2",
      "Seo",
    ]);
  });

  it("imports from another project the caller can read, and only from one", async () => {
    const t = newBackend();
    const { owner, projectId, environmentId: sourceEnvironmentId } = await setupProject(t);
    await changeSchema(owner, sourceEnvironmentId, [{ op: "createModel", model: postModel }]);
    const targetProjectId = await owner.mutation(api.projects.create, {
      name: "Target",
      slug: "target",
    });
    const [target] = await owner.query(api.environments.listByProject, {
      projectId: targetProjectId,
    });
    if (!target) throw new Error("no target environment");
    const { items } = await owner.mutation(api.schemaImport.propose, {
      environmentId: target._id,
      source: { environmentId: sourceEnvironmentId },
      items: ["Post"],
      resolutions: {},
    });
    expect(items).toEqual([expect.objectContaining({ apiId: "Post", action: "create" })]);

    // A developer of the target who isn't a member of the source project can't read it.
    const developer = await addMember(t, targetProjectId, "dev", "developer");
    expect(
      await errorCode(
        developer.mutation(api.schemaImport.propose, {
          environmentId: target._id,
          source: { environmentId: sourceEnvironmentId },
          items: ["Post"],
          resolutions: {},
        }),
      ),
    ).toBe("NOT_FOUND");
    // And a viewer of the source can't write the target's schema.
    const viewer = await addMember(t, projectId, "viewer", "viewer");
    expect(
      await errorCode(
        viewer.mutation(api.schemaImport.propose, {
          environmentId: sourceEnvironmentId,
          source: { template: "blog" },
          items: ["Post"],
          resolutions: {},
        }),
      ),
    ).toBe("FORBIDDEN");
  });

  it("creates a draft changeset through the management API", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    await changeSchema(owner, environmentId, [{ op: "createModel", model: postModel }]);
    const { token } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "CLI",
      permissions: ["content:read", "schema:write"],
      stages: ["DRAFT"],
    });
    const response = await t.mutation(internal.schemaImport.managementImport, {
      token,
      body: JSON.stringify({
        template: "blog",
        items: ["Post"],
        resolutions: { Post: { action: "rename", apiId: "Article" } },
      }),
    });
    expect(response.status).toBe(200);
    const body = JSON.parse(response.body);
    expect(body.items).toContainEqual(
      expect.objectContaining({ apiId: "Post", action: "rename", targetApiId: "Article" }),
    );
    const drafts = await owner.query(api.changesets.list, { environmentId, status: "draft" });
    expect(drafts.map((draft) => [draft._id, draft.source])).toEqual([[body.changesetId, "code"]]);

    const { token: readOnly } = await owner.mutation(api.apiTokens.create, {
      environmentId,
      name: "Reader",
      permissions: ["content:read"],
      stages: ["DRAFT"],
    });
    const refused = await t.mutation(internal.schemaImport.managementImport, {
      token: readOnly,
      body: JSON.stringify({ template: "blog", items: ["Post"] }),
    });
    expect(refused.status).toBe(403);
    const dryRun = await t.mutation(internal.schemaImport.managementImport, {
      token: readOnly,
      body: JSON.stringify({ template: "blog", items: ["Post"], dryRun: true }),
    });
    expect(JSON.parse(dryRun.body).changesetId).toBeUndefined();
    expect(dryRun.status).toBe(200);
  });
});

describe("schema health", () => {
  it("lints the schema with entry counts", async () => {
    const t = newBackend();
    const { owner, environmentId } = await setupProject(t);
    const { titleFieldId: _title, ...untitled } = eventModel;
    await changeSchema(owner, environmentId, [{ op: "createModel", model: untitled }]);
    await owner.mutation(api.entries.create, {
      environmentId,
      modelApiId: "Event",
      data: { title: "One" },
    });
    const { findings } = await owner.query(api.schemaHealth.lint, { environmentId });
    expect(findings.map((finding) => `${finding.rule} ${finding.target}`)).toEqual(
      expect.arrayContaining(["missing-title Event", "required-without-initial Event"]),
    );
    const fix = findings.find((finding) => finding.rule === "missing-title")?.fix;
    expect(fix?.ops).toEqual([
      { op: "updateModel", modelId: "mdl_event", patch: { titleFieldId: "fld_ev_title" } },
    ]);
  });
});
