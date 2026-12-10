import { describe, expect, it } from "vitest";
import { inferSchemaFromSample, parseCsv } from "./sample";

describe("inferSchemaFromSample", () => {
  it("parses quoted CSV cells and infers typed fields", () => {
    expect(parseCsv('a,b\n"x, ""y""",2\n')).toEqual([
      ["a", "b"],
      ['x, "y"', "2"],
    ]);
    const { schema } = inferSchemaFromSample(
      "Product name,Price,In stock,Released\nLamp,19.5,true,2026-01-02\nDesk,120,false,2026-03-04\n",
      { name: "Product" },
    );
    const [model] = schema.models;
    expect(model?.apiId).toBe("Product");
    expect(
      Object.fromEntries(model?.fields.map((field) => [field.apiId, field.type]) ?? []),
    ).toEqual({ productName: "string", price: "float", inStock: "boolean", released: "date" });
  });

  it("reads JSON samples the same way as URLs", () => {
    const { schema } = inferSchemaFromSample('[{"title":"Hi","views":3}]', { name: "Post" });
    expect(schema.models[0]?.fields.map((field) => [field.apiId, field.type])).toEqual([
      ["title", "string"],
      ["views", "int"],
    ]);
  });
});
