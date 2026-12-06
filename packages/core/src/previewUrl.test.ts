import { describe, expect, it } from "vitest";
import { postModel } from "./__fixtures__/blog";
import { checkPreviewTemplate, resolvePreviewUrl } from "./previewUrl";

describe("checkPreviewTemplate", () => {
  it("accepts field and built-in placeholders", () => {
    expect(
      checkPreviewTemplate(
        "https://example.com/blog/{slug}?locale={locale}&preview={token}",
        postModel,
      ),
    ).toBeNull();
    expect(checkPreviewTemplate("http://localhost:3001/{category}/{id}", postModel)).toBeNull();
  });

  it("rejects unknown placeholders, structured or list fields, and non-http URLs", () => {
    expect(checkPreviewTemplate("https://example.com/{nope}", postModel)).toMatch(/\{nope\}/);
    expect(checkPreviewTemplate("https://example.com/{body}", postModel)).toMatch(/can't be used/);
    expect(checkPreviewTemplate("https://example.com/{tags}", postModel)).toMatch(/can't be used/);
    expect(checkPreviewTemplate("/blog/{slug}", postModel)).toMatch(/absolute URL/);
    expect(checkPreviewTemplate("javascript:alert({slug})", postModel)).toMatch(/http/);
  });
});

describe("resolvePreviewUrl", () => {
  it("encodes values and leaves missing ones empty", () => {
    expect(
      resolvePreviewUrl("https://example.com/{slug}?q={title}&preview={token}&x={missing}", {
        slug: "hello-world",
        title: "Tom & Jerry/2",
        token: "tsr_a-b_c",
      }),
    ).toBe("https://example.com/hello-world?q=Tom%20%26%20Jerry%2F2&preview=tsr_a-b_c&x=");
  });
});
