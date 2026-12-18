import { describe, expect, it } from "vitest";
import { readDocs } from "./docs";

describe("readDocs", () => {
  it("finds the preview setup for a how-to question with the person's URL in it", () => {
    const found = readDocs({
      query: "how do I add the preview to https://www.johnjlong.com/blog my blog?",
    });
    expect(found).toMatchObject({
      results: expect.arrayContaining([
        expect.objectContaining({ page: "CONTENT-API.md", section: "previews" }),
      ]),
    });
  });

  it("reads the section a docs link points at, with its subsections", () => {
    const found = readDocs({ page: "./VISUAL-EDITING.md#setting-up-a-frontend" });
    expect(found).toMatchObject({ page: "VISUAL-EDITING.md", section: "setting-up-a-frontend" });
    const text = "text" in found ? String(found.text) : "";
    expect(text.startsWith("## Setting up a frontend")).toBe(true);
    expect(text).toContain("enableVisualEditing");
    expect(text).not.toContain("## In the Studio");
  });

  it("outlines a long page instead of returning all of it", () => {
    const found = readDocs({ page: "content-api" });
    expect(found).toMatchObject({
      page: "CONTENT-API.md",
      outline: expect.arrayContaining([{ id: "previews", heading: "Previews", depth: 2 }]),
    });
    expect(found).not.toHaveProperty("text");
  });
});
