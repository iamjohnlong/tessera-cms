import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applyOps, type ModelDef, type SchemaSnapshot } from "@tessera-cms/core";
import { afterEach, describe, expect, it, vi } from "vitest";
import { blogSnapshot, field, postModel } from "../../core/src/__fixtures__/blog";
import { printConfig } from "./codegen";
import { resolveConfig } from "./config";
import { loadConfig } from "./load";
import { planSchema } from "./plan";
import { runLint } from "./schemaTools";

const folders: string[] = [];
afterEach(async () => {
  vi.restoreAllMocks();
  await Promise.all(folders.splice(0).map((folder) => rm(folder, { recursive: true })));
});

async function writeConfig(source: string): Promise<string> {
  const folder = await mkdtemp(join(tmpdir(), "tessera-schema-"));
  folders.push(folder);
  const path = join(folder, "tessera.config.ts");
  await writeFile(path, source);
  return path;
}

/** Post with `videoUrl` shown for videos and `endDate` required when several rules hold. */
const conditional: SchemaSnapshot = {
  ...blogSnapshot,
  models: blogSnapshot.models.map(
    (model): ModelDef =>
      model.id === postModel.id
        ? {
            ...model,
            fields: [
              ...model.fields,
              field({
                id: "fld_post_video",
                apiId: "videoUrl",
                type: "url",
                config: {
                  showWhen: {
                    match: "all",
                    rules: [{ fieldId: "fld_post_category", op: "eq", value: "guide" }],
                  },
                },
              }),
              field({
                id: "fld_post_end",
                apiId: "endDate",
                type: "date",
                config: {
                  requiredWhen: {
                    match: "any",
                    rules: [
                      { fieldId: "fld_post_rating", op: "in", value: [4, 5] },
                      { fieldId: "fld_post_tags", op: "isNotEmpty" },
                    ],
                  },
                },
              }),
            ],
          }
        : model,
  ),
};

describe("conditional fields as code", () => {
  it("pulls conditions by apiId and plans nothing when applied back", async () => {
    expect(applyOps(blogSnapshot, planSchema(blogSnapshot, conditional).ops)).toEqual(conditional);
    const source = printConfig(conditional);
    expect(source).toContain('showWhen: { field: "category", op: "eq", value: "guide" }');
    expect(source).toContain("any: [");
    const config = await loadConfig(await writeConfig(source));
    const resolved = resolveConfig(
      { models: config.models ?? [], enumerations: config.enumerations },
      conditional,
    );
    expect(resolved).toEqual(conditional);
    expect(planSchema(conditional, resolved).ops).toEqual([]);
  });
});

describe("tessera lint", () => {
  it("lints the config file and fails on errors", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    const clean = await writeConfig(printConfig(blogSnapshot));
    expect(await runLint(["--config", clean])).toBe(0);
    const hidden = printConfig(blogSnapshot).replace(
      'apiId: "rating",',
      'apiId: "rating", required: true, visibility: "hidden",',
    );
    expect(await runLint(["--config", await writeConfig(hidden)])).toBe(1);
    expect(log.mock.calls.flat().join("\n")).toContain(
      "error   Post.rating: Post.rating is required",
    );
  });

  it("notes localized component fields whose inner flags do nothing", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    // Post.seo has items per locale, and Seo.metaTitle is localized too.
    const source = printConfig(blogSnapshot)
      .replace('apiId: "seo",', 'apiId: "seo", localized: true,')
      .replace('apiId: "metaTitle",', 'apiId: "metaTitle", localized: true,');
    expect(await runLint(["--config", await writeConfig(source)])).toBe(0);
    expect(log.mock.calls.flat().join("\n")).toContain(
      "note    Post.seo: Post.seo is localized, so each locale has its own items: the localized flag of Seo.metaTitle has no effect in it",
    );
  });
});
