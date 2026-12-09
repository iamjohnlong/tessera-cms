import { describe, expect, it } from "vitest";
import { blogSnapshot, field, postModel } from "./__fixtures__/blog";
import { applyOps, isDestructiveOp, SchemaError } from "./applyOps";
import { diffSchemas } from "./diff";
import type { SchemaOp } from "./ops";
import type { SchemaSnapshot, TaxonomyDef } from "./schemaTypes";
import {
  checkTaxonomyValue,
  type TaxonomyTermInfo,
  TERM_WITHIN_PREFIX,
  taxonomyWithinValues,
} from "./taxonomy";

const topics: TaxonomyDef = { id: "tax_topics", apiId: "Topics", displayName: "Topics" };
const topicField = field({
  id: "fld_post_topic",
  apiId: "topic",
  type: "taxonomy",
  filterable: true,
  config: { taxonomyId: topics.id },
});

function issuesOf(snapshot: SchemaSnapshot, ops: SchemaOp[]): string[] {
  try {
    applyOps(snapshot, ops);
    return [];
  } catch (error) {
    if (error instanceof SchemaError) return error.issues.map((issue) => issue.message);
    throw error;
  }
}

/** Blog with the Topics taxonomy and a `topic` field on posts. */
const tagged = applyOps(blogSnapshot, [
  { op: "createTaxonomy", taxonomy: topics },
  { op: "addField", modelId: postModel.id, field: topicField },
]);

function normalize(snapshot: SchemaSnapshot): SchemaSnapshot {
  const byId = <T extends { id: string }>(items: readonly T[]) =>
    [...items].sort((a, b) => a.id.localeCompare(b.id));
  return {
    models: byId(snapshot.models),
    enumerations: byId(snapshot.enumerations),
    ...(snapshot.taxonomies ? { taxonomies: byId(snapshot.taxonomies) } : {}),
  };
}

describe("taxonomy schema ops", () => {
  it("creates, renames and deletes a taxonomy, dropping the key when none are left", () => {
    expect(tagged.taxonomies).toEqual([topics]);
    const renamed = applyOps(tagged, [
      { op: "updateTaxonomy", taxonomyId: topics.id, patch: { apiId: "Subjects" } },
    ]);
    expect(renamed.taxonomies?.[0]?.apiId).toBe("Subjects");
    const deleted = applyOps(tagged, [
      { op: "deleteField", modelId: postModel.id, fieldId: topicField.id },
      { op: "deleteTaxonomy", taxonomyId: topics.id },
    ]);
    expect("taxonomies" in deleted).toBe(false);
  });

  it("refuses a taxonomy field without an existing taxonomy", () => {
    expect(
      issuesOf(blogSnapshot, [{ op: "addField", modelId: postModel.id, field: topicField }]),
    ).toEqual([`Taxonomy "tax_topics" doesn't exist`]);
    expect(
      issuesOf(blogSnapshot, [
        { op: "addField", modelId: postModel.id, field: { ...topicField, config: {} } },
      ]),
    ).toEqual(["A taxonomy field needs a taxonomy"]);
  });

  it("refuses deleting a taxonomy a field still uses", () => {
    expect(issuesOf(tagged, [{ op: "deleteTaxonomy", taxonomyId: topics.id }])).toEqual([
      `Can't delete taxonomy "Topics": field "Post.topic" still uses it`,
    ]);
  });

  it("refuses duplicate taxonomy apiIds and taxonomy settings on other types", () => {
    expect(
      issuesOf(tagged, [
        { op: "createTaxonomy", taxonomy: { ...topics, id: "tax_other" } },
        {
          op: "updateField",
          modelId: postModel.id,
          fieldId: "fld_post_title",
          patch: { config: { leafOnly: true } },
        },
      ]),
    ).toEqual([
      'Duplicate taxonomy apiId "Topics"',
      "Only taxonomy fields have a taxonomy, leaf-only or subtree setting",
    ]);
  });

  it("counts deleting a taxonomy as destructive", () => {
    expect(isDestructiveOp({ op: "deleteTaxonomy", taxonomyId: topics.id }, tagged)).toBe(true);
    expect(isDestructiveOp({ op: "createTaxonomy", taxonomy: topics }, blogSnapshot)).toBe(false);
  });

  it("round-trips taxonomies through diffSchemas", () => {
    const cases: [SchemaSnapshot, SchemaSnapshot][] = [
      [blogSnapshot, tagged],
      [tagged, blogSnapshot],
      [
        tagged,
        applyOps(tagged, [
          {
            op: "updateTaxonomy",
            taxonomyId: topics.id,
            patch: { displayName: "Subjects", description: "What a post is about" },
          },
          {
            op: "updateField",
            modelId: postModel.id,
            fieldId: topicField.id,
            patch: {
              list: true,
              config: { taxonomyId: topics.id, leafOnly: true, rootTermId: "trm_tech" },
            },
          },
        ]),
      ],
    ];
    for (const [from, to] of cases) {
      expect(normalize(applyOps(from, diffSchemas(from, to)))).toEqual(normalize(to));
    }
  });
});

describe("hierarchical models", () => {
  const on = applyOps(blogSnapshot, [
    { op: "updateModel", modelId: postModel.id, patch: { hierarchical: true } },
  ]);

  it("round-trips the hierarchical flag", () => {
    expect(on.models.find((model) => model.id === postModel.id)?.hierarchical).toBe(true);
    expect(normalize(applyOps(blogSnapshot, diffSchemas(blogSnapshot, on)))).toEqual(normalize(on));
    const off = applyOps(on, [
      { op: "updateModel", modelId: postModel.id, patch: { hierarchical: null } },
    ]);
    expect(normalize(applyOps(on, diffSchemas(on, off)))).toEqual(normalize(off));
  });

  it("counts turning a hierarchy off as destructive, and on as not", () => {
    const off: SchemaOp = {
      op: "updateModel",
      modelId: postModel.id,
      patch: { hierarchical: null },
    };
    expect(isDestructiveOp(off, on)).toBe(true);
    expect(
      isDestructiveOp(
        { op: "updateModel", modelId: postModel.id, patch: { hierarchical: true } },
        blogSnapshot,
      ),
    ).toBe(false);
  });

  it("reserves the hierarchy field names and refuses hierarchical components", () => {
    expect(
      issuesOf(blogSnapshot, [
        { op: "updateModel", modelId: postModel.id, patch: { hierarchical: true } },
        {
          op: "addField",
          modelId: postModel.id,
          field: field({ id: "fld_post_path", apiId: "path", type: "string" }),
        },
        { op: "updateModel", modelId: "mdl_seo", patch: { hierarchical: true } },
      ]),
    ).toEqual([
      "A component can't be hierarchical; only models with many entries can",
      `"path" is reserved in hierarchical models`,
    ]);
  });
});

describe("taxonomy values", () => {
  // Tech → Web → Frontend; Tech → Hardware.
  const term = (
    id: string,
    ancestorIds: string[],
    hasChildren: boolean,
    taxonomyId = topics.id,
  ): TaxonomyTermInfo => ({ id, taxonomyId, apiId: id.slice(4), ancestorIds, hasChildren });
  const terms = new Map(
    [
      term("trm_tech", [], true),
      term("trm_web", ["trm_tech"], true),
      term("trm_frontend", ["trm_tech", "trm_web"], false),
      term("trm_hardware", ["trm_tech"], false),
      term("trm_other", [], false, "tax_other"),
    ].map((info) => [info.id, info]),
  );
  const codes = (fieldDef: typeof topicField, value: unknown) =>
    checkTaxonomyValue(fieldDef, value, terms).map((issue) => `${issue.path}:${issue.code}`);

  it("accepts terms of the field's taxonomy and refuses others", () => {
    expect(codes(topicField, "trm_web")).toEqual([]);
    expect(codes(topicField, "trm_other")).toEqual(["topic:taxonomyTerm"]);
    expect(codes(topicField, "trm_missing")).toEqual(["topic:taxonomyTerm"]);
    expect(codes(topicField, null)).toEqual([]);
  });

  it("takes only leaves when the field is leaf-only", () => {
    const leafOnly = {
      ...topicField,
      list: true,
      config: { taxonomyId: topics.id, leafOnly: true },
    };
    expect(codes(leafOnly, ["trm_frontend", "trm_hardware"])).toEqual([]);
    expect(codes(leafOnly, ["trm_frontend", "trm_web"])).toEqual(["topic[1]:taxonomyTerm"]);
  });

  it("takes only the subtree's root and its descendants when limited to a subtree", () => {
    const subtree = { ...topicField, config: { taxonomyId: topics.id, rootTermId: "trm_web" } };
    expect(codes(subtree, "trm_web")).toEqual([]);
    expect(codes(subtree, "trm_frontend")).toEqual([]);
    expect(codes(subtree, "trm_hardware")).toEqual(["topic:taxonomyTerm"]);
    expect(codes(subtree, "trm_tech")).toEqual(["topic:taxonomyTerm"]);
  });

  it("indexes each term and its ancestors once for _descendants_of", () => {
    expect(taxonomyWithinValues(["trm_frontend", "trm_hardware"], terms).sort()).toEqual(
      ["trm_frontend", "trm_hardware", "trm_tech", "trm_web"]
        .map((id) => `${TERM_WITHIN_PREFIX}${id}`)
        .sort(),
    );
  });
});
