import { describe, expect, it } from "vitest";
import { blogSnapshot, field, postModel } from "./__fixtures__/blog";
import { applyOps, SchemaError } from "./applyOps";
import { diffSchemas } from "./diff";
import { pickPath } from "./remote";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";
import { validateEntryData } from "./validateEntry";

const remoteField = (overrides: Partial<FieldDef> = {}): FieldDef =>
  field({
    id: "fld_shop",
    apiId: "shopProduct",
    type: "remote",
    config: {
      remoteSourceId: "rsc_shop",
      remoteType: "Product",
      remoteRequest: { path: "products/{{doc.slug}}?locale={{locale}}" },
    },
    ...overrides,
  });

const pickField = field({
  id: "fld_pick",
  apiId: "product",
  type: "externalReference",
  config: { remoteSourceId: "rsc_shop", remoteType: "Product" },
});

const withFields = (...fields: FieldDef[]): SchemaSnapshot => ({
  ...blogSnapshot,
  models: blogSnapshot.models.map((model) =>
    model.id === postModel.id ? { ...model, fields: [...model.fields, ...fields] } : model,
  ),
});

function issues(snapshot: SchemaSnapshot): string[] {
  try {
    applyOps(snapshot, []);
    return [];
  } catch (error) {
    if (error instanceof SchemaError) return error.issues.map((issue) => issue.message);
    throw error;
  }
}

describe("remote and external reference fields", () => {
  it("accepts a valid config and checks the remote invariants", () => {
    expect(issues(withFields(remoteField(), pickField))).toEqual([]);
    expect(issues(withFields(remoteField({ required: true })))).toContain(
      "A remote field is fetched, not entered, so it can't be required or preset",
    );
    expect(issues(withFields(remoteField({ localized: true })))).toContain(
      "Fields of type remote can't be localized",
    );
    expect(issues(withFields(remoteField({ filterable: true })))).toContain(
      "Fields of type remote can't be filterable",
    );
    expect(
      issues(
        withFields(
          remoteField({
            config: {
              remoteSourceId: "rsc_shop",
              remoteType: "Product",
              remoteRequest: { path: "products/{{doc.nope}}?q={{query}}" },
            },
          }),
        ),
      ),
    ).toEqual(
      expect.arrayContaining([
        '{{doc.nope}}: "Post" has no stored field "nope"',
        expect.stringContaining("{{query}} isn't available here"),
      ]),
    );
    expect(issues(withFields({ ...pickField, config: { remoteSourceId: "rsc_shop" } }))).toContain(
      "Choose the remote type this field returns",
    );
    const titleWithSource = postModel.fields.map((f) =>
      f.apiId === "title" ? { ...f, config: { remoteSourceId: "rsc_shop" } } : f,
    );
    const snapshot: SchemaSnapshot = {
      ...blogSnapshot,
      models: blogSnapshot.models.map((model) =>
        model.id === postModel.id ? { ...model, fields: titleWithSource } : model,
      ),
    };
    expect(issues(snapshot)).toContain(
      "Only remote and external reference fields have a remote source",
    );
  });

  it("validates stored values: remote fields take none, references only their shape", () => {
    const model: ModelDef = { ...postModel, fields: [remoteField(), pickField] };
    const check = (data: Record<string, unknown>) => {
      const result = validateEntryData(model, blogSnapshot, data, { mode: "draft" });
      return result.ok ? [] : result.errors.map((error) => `${error.path}:${error.code}`);
    };
    expect(check({ product: { source: "rsc_shop", type: "Product", id: "gid://1" } })).toEqual([]);
    expect(
      check({ product: { source: "rsc_shop", type: "Product", id: "1", label: "Shirt" } }),
    ).toEqual([]);
    expect(check({ product: { source: "rsc_other", type: "Product", id: "1" } })).toEqual([
      "product:type",
    ]);
    expect(check({ product: { source: "rsc_shop", type: "Product", id: "" } })).toEqual([
      "product:type",
    ]);
    expect(check({ shopProduct: { title: "x" } })).toEqual(["shopProduct:type"]);
  });

  it("round-trips through diffSchemas", () => {
    const to = withFields(remoteField(), { ...pickField, list: true });
    const result = applyOps(blogSnapshot, diffSchemas(blogSnapshot, to));
    expect(result.models.find((model) => model.id === postModel.id)).toEqual(
      to.models.find((model) => model.id === postModel.id),
    );
    const changed = withFields(
      remoteField({
        config: {
          remoteSourceId: "rsc_shop",
          remoteType: "Product",
          remoteRequest: { path: "products/{{doc.id}}", resultPath: "product" },
        },
      }),
    );
    const updated = applyOps(to, diffSchemas(to, changed));
    expect(updated.models.find((model) => model.id === postModel.id)).toEqual(
      changed.models.find((model) => model.id === postModel.id),
    );
  });

  it("picks result paths, mapping over lists", () => {
    const response = { products: { edges: [{ node: { id: 1 } }, { node: { id: 2 } }] } };
    expect(pickPath(response, "products.edges[].node")).toEqual([{ id: 1 }, { id: 2 }]);
    expect(pickPath(response, "products.edges.1.node.id")).toBe(2);
    expect(pickPath(response, "products.missing")).toBeNull();
    expect(pickPath(response, "")).toBe(response);
  });
});
