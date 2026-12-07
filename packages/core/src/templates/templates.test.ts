import { describe, expect, it } from "vitest";
import { applyOps } from "../applyOps";
import { EMPTY_SNAPSHOT } from "../schemaTypes";
import { validateEntryData } from "../validateEntry";
import {
  BLANK_TEMPLATE,
  getProjectTemplate,
  PROJECT_TEMPLATES,
  resolveSampleReferences,
  templateOps,
} from "./index";

describe("project templates", () => {
  it("offers blank plus the five starters from MOD-13 under distinct ids", () => {
    expect(PROJECT_TEMPLATES.map((template) => template.id)).toEqual([
      "blank",
      "blog",
      "docs",
      "marketing",
      "ecommerce",
      "multiBrand",
    ]);
    expect(getProjectTemplate("blog")?.name).toBe("Blog");
    expect(getProjectTemplate("nope")).toBeUndefined();
    expect(templateOps(BLANK_TEMPLATE)).toEqual([]);
  });

  describe.each(PROJECT_TEMPLATES.filter((template) => template.id !== "blank"))(
    "$name",
    (template) => {
      it("applies cleanly to an empty schema", () => {
        const snapshot = applyOps(EMPTY_SNAPSHOT, templateOps(template));
        expect(snapshot.models.map((model) => model.apiId).sort()).toEqual(
          template.models.map((model) => model.apiId).sort(),
        );
        expect(snapshot.enumerations).toHaveLength(template.enumerations.length);
        for (const model of snapshot.models) {
          if (model.kind !== "component") expect(model.titleFieldId).toBeDefined();
        }
      });

      it("has sample entries that validate, reference earlier samples, and keep unique values", () => {
        const snapshot = applyOps(EMPTY_SNAPSHOT, templateOps(template));
        expect(template.samples.length).toBeGreaterThan(0);
        const created: Record<string, string> = {};
        const uniqueValues = new Set<string>();
        for (const sample of template.samples) {
          const model = snapshot.models.find((candidate) => candidate.apiId === sample.model);
          expect(model, `${sample.key}: model ${sample.model}`).toBeDefined();
          if (!model) continue;
          expect(model.kind).not.toBe("component");
          const data = resolveSampleReferences(model, snapshot, sample.data, (key) => {
            expect(created[key], `${sample.key} references ${key} before it exists`).toBeDefined();
            return created[key] ?? key;
          });
          const result = validateEntryData(model, snapshot, data, {
            mode: sample.publish ? "publish" : "draft",
          });
          expect(result, sample.key).toEqual({ ok: true });
          for (const field of model.fields.filter((candidate) => candidate.unique)) {
            const value = `${model.apiId}.${field.apiId}=${String(data[field.apiId])}`;
            if (data[field.apiId] === undefined) continue;
            expect(uniqueValues.has(value), value).toBe(false);
            uniqueValues.add(value);
          }
          created[sample.key] = `entry_${sample.key}`;
        }
      });
    },
  );

  it("resolves sample keys in references nested in components", () => {
    const template = getProjectTemplate("marketing");
    if (!template) throw new Error("missing marketing template");
    const snapshot = applyOps(EMPTY_SNAPSHOT, templateOps(template));
    const page = snapshot.models.find((model) => model.apiId === "Page");
    if (!page) throw new Error("missing Page");
    const resolved = resolveSampleReferences(
      page,
      snapshot,
      {
        parent: "home",
        sections: [{ component: "TeamGrid", data: { members: ["lin", "sam"] } }],
      },
      (key) => `id:${key}`,
    );
    expect(resolved).toEqual({
      parent: "id:home",
      sections: [{ component: "TeamGrid", data: { members: ["id:lin", "id:sam"] } }],
    });
  });

  it("gives every instantiation fresh ids", () => {
    const template = getProjectTemplate("blog");
    if (!template) throw new Error("missing blog template");
    const first = applyOps(EMPTY_SNAPSHOT, templateOps(template));
    const second = applyOps(EMPTY_SNAPSHOT, templateOps(template));
    expect(first.models[0]?.id).not.toBe(second.models[0]?.id);
  });
});
