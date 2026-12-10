import { applyOps, MAX_FILTERABLE_FIELDS_PER_MODEL } from "./applyOps";
import { conditionFieldIds } from "./conditions";
import type { FieldType } from "./fieldTypes";
import { hierarchySlugField } from "./hierarchy";
import { newId } from "./ids";
import { isInverseField } from "./inverse";
import { humanizeApiId, toFieldApiId, toModelApiId } from "./naming";
import type { SchemaOp } from "./ops";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/**
 * Schema linting (MOD-17): advice about a schema that `applyOps` accepts but that will likely
 * cause trouble: slow filters, confusing uniqueness, dead definitions, fields editors can't fill.
 * Pure; findings can carry ops that fix them, to propose as a draft changeset.
 */

export type SchemaLintSeverity = "error" | "warning" | "info";

export const SCHEMA_LINT_RULES = {
  "missing-title": { severity: "warning", title: "Model without a title field" },
  "deep-nesting": { severity: "warning", title: "Deeply nested components" },
  "filterable-candidate": { severity: "info", title: "Field likely filtered but not filterable" },
  "unique-semantics": { severity: "warning", title: "Unique field that isn't an identifier" },
  "localized-unique": { severity: "warning", title: "Localized unique field" },
  "unused-component": { severity: "warning", title: "Unused component" },
  "unused-enumeration": { severity: "warning", title: "Unused enumeration" },
  "unused-taxonomy": { severity: "warning", title: "Unused taxonomy" },
  "one-way-reference": { severity: "info", title: "Reference without a way back" },
  "wide-model": { severity: "warning", title: "Very wide model" },
  naming: { severity: "warning", title: "Inconsistent apiId casing" },
  "rich-text-embeds": { severity: "info", title: "Rich text without embeds" },
  "required-without-initial": {
    severity: "info",
    title: "Required fields without initial values",
  },
  "required-not-editable": { severity: "error", title: "Required field editors can't fill" },
  "condition-not-editable": {
    severity: "warning",
    title: "Condition on a field editors can't set",
  },
  "condition-redundant": { severity: "info", title: "Required-when on an always required field" },
  "localized-inner-ignored": {
    severity: "info",
    title: "Localized fields inside a localized component field",
  },
  "localized-component-without-text": {
    severity: "info",
    title: "Localized component field without text",
  },
  "deprecated-in-use": { severity: "warning", title: "Deprecated field still in use" },
  "slug-path-in-hierarchy": { severity: "warning", title: "Path slug in a hierarchical model" },
} as const satisfies Record<string, { severity: SchemaLintSeverity; title: string }>;

export type SchemaLintRule = keyof typeof SCHEMA_LINT_RULES;

export interface SchemaLintFinding {
  rule: SchemaLintRule;
  severity: SchemaLintSeverity;
  /** What's wrong, naming the elements by apiId. */
  message: string;
  /** How to fix it by hand. */
  hint: string;
  /** Where: `Post`, `Post.slug`, `Category`. */
  target: string;
  modelId?: string;
  fieldId?: string;
  enumerationId?: string;
  taxonomyId?: string;
  /** Ops that fix it, valid against the linted schema; propose them as a draft changeset. */
  fix?: { title: string; ops: SchemaOp[] };
}

export interface SchemaLintOptions {
  /** Entries per model id, counted up to any cap; models without a count are treated as unknown. */
  entryCounts?: Readonly<Record<string, number>>;
}

/** Fields wider than this are hard to edit and to query. */
export const WIDE_MODEL_FIELDS = 60;
/** Component levels below a model before nesting is flagged. */
export const MAX_COMPONENT_DEPTH = 3;
/** Entries above which unindexed filter candidates are worth indexing. */
export const LARGE_MODEL_ENTRIES = 500;

/** Types usually used to filter lists: worth making filterable on big models (slugs on any). */
const FILTER_CANDIDATES: Partial<Record<FieldType, true>> = {
  slug: true,
  enum: true,
  boolean: true,
  date: true,
  datetime: true,
  taxonomy: true,
};

/** Types whose uniqueness is natural. Other unique fields should be named like identifiers. */
const IDENTIFIER_TYPES: Partial<Record<FieldType, true>> = { slug: true, email: true, url: true };
const IDENTIFIER_NAME =
  /(slug|sku|code|key|handle|email|isbn|ean|upc|gtin|uuid|guid|id|ref|reference|number|no|username|login|domain|path|url|uri|hash)$/i;

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/;
const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/;

const SEVERITY_ORDER: Record<SchemaLintSeverity, number> = { error: 0, warning: 1, info: 2 };

/** Every finding for `snapshot`: errors first, then warnings, then advice. */
export function lintSchema(
  snapshot: SchemaSnapshot,
  options: SchemaLintOptions = {},
): SchemaLintFinding[] {
  const findings: SchemaLintFinding[] = [];
  const counts = options.entryCounts ?? {};
  const modelsById = new Map(snapshot.models.map((model) => [model.id, model]));
  const add = (
    rule: SchemaLintRule,
    finding: Omit<SchemaLintFinding, "rule" | "severity" | "fix"> & {
      severity?: SchemaLintSeverity;
      fix?: { title: string; ops: SchemaOp[] };
    },
  ) => {
    const { fix, severity, ...rest } = finding;
    findings.push({
      rule,
      severity: severity ?? SCHEMA_LINT_RULES[rule].severity,
      ...rest,
      // A fix is offered only when it applies cleanly to the schema as it is.
      ...(fix && fixApplies(snapshot, fix.ops) ? { fix } : {}),
    });
  };
  const allFields = snapshot.models.flatMap((model) => model.fields);
  const usedComponents = new Set(
    allFields.flatMap((field) => field.config?.allowedComponentIds ?? []),
  );
  const usedEnumerations = new Set(allFields.flatMap((field) => field.config?.enumerationId ?? []));
  const usedTaxonomies = new Set(allFields.flatMap((field) => field.config?.taxonomyId ?? []));
  const takenNames = new Set([
    ...snapshot.models.flatMap((model) => [model.apiId, model.pluralApiId]),
    ...snapshot.enumerations.map((enumeration) => enumeration.apiId),
    ...(snapshot.taxonomies ?? []).map((taxonomy) => taxonomy.apiId),
  ]);

  for (const model of snapshot.models) {
    const modelId = model.id;
    const count = counts[modelId];
    const fieldTarget = (field: FieldDef) => `${model.apiId}.${field.apiId}`;
    const filterable = model.fields.filter((field) => field.filterable).length;

    if (model.kind === "model" && model.titleFieldId === undefined) {
      const candidate = model.fields.find((field) => field.type === "string" && !field.list);
      add("missing-title", {
        message: `${model.apiId} has no title field, so its entries show as ids in lists, pickers and search results`,
        hint: candidate
          ? `Make ${candidate.apiId} (or another single string field) the title field`
          : "Add a single string field, like title or name, and make it the title field",
        target: model.apiId,
        modelId,
        ...(candidate
          ? {
              fix: {
                title: `Use ${model.apiId}.${candidate.apiId} as the title field`,
                ops: [{ op: "updateModel", modelId, patch: { titleFieldId: candidate.id } }],
              },
            }
          : {}),
      });
    }

    if (model.kind !== "component") {
      const chain = deepestComponentChain(model, modelsById);
      if (chain.length - 1 > MAX_COMPONENT_DEPTH) {
        add("deep-nesting", {
          message: `${model.apiId} nests components ${chain.length - 1} levels deep (${chain.join(" → ")})`,
          hint: `Keep components at most ${MAX_COMPONENT_DEPTH} levels deep: flatten a level, or reference entries instead of embedding them`,
          target: model.apiId,
          modelId,
        });
      }
    }

    if (model.fields.length > WIDE_MODEL_FIELDS) {
      add("wide-model", {
        message: `${model.apiId} has ${model.fields.length} fields`,
        hint: "Move related fields into components, or split the model; field groups (tabs, sections) make long forms easier to edit",
        target: model.apiId,
        modelId,
      });
    }

    if (!PASCAL_CASE.test(model.apiId) || !PASCAL_CASE.test(model.pluralApiId)) {
      const apiId = toModelApiId(humanizeApiId(model.apiId));
      const pluralApiId = toModelApiId(humanizeApiId(model.pluralApiId));
      add("naming", {
        message: `${model.apiId} (plural ${model.pluralApiId}) isn't PascalCase like the other type names`,
        hint: `Rename it ${apiId} (plural ${pluralApiId}); API clients that use the old names need updating`,
        target: model.apiId,
        modelId,
        fix: {
          title: `Rename ${model.apiId} to ${apiId}`,
          ops: [{ op: "updateModel", modelId, patch: { apiId, pluralApiId } }],
        },
      });
    }

    // References that go one way: the other model has nothing pointing back.
    const reported = new Set<string>();
    for (const field of model.fields) {
      if (field.type !== "reference" || model.kind === "component") continue;
      for (const targetId of field.config?.allowedModelIds ?? []) {
        const target = modelsById.get(targetId);
        if (!target || target.id === model.id || reported.has(target.id)) continue;
        // A two-way reference's inverse field leads back, like any reference to the model.
        const pointsBack = target.fields.some(
          (other) =>
            other.type === "reference" && other.config?.allowedModelIds?.includes(model.id),
        );
        if (pointsBack) continue;
        reported.add(target.id);
        const inverseApiId = toFieldApiId(humanizeApiId(model.pluralApiId));
        const free =
          !isInverseField(field) &&
          inverseApiId !== "" &&
          !target.fields.some((other) => other.apiId === inverseApiId);
        add("one-way-reference", {
          message: `${fieldTarget(field)} points at ${target.apiId}, but nothing on ${target.apiId} leads back to ${model.pluralApiId}`,
          hint: `Find them by filtering ${model.pluralApiId} on ${field.apiId}; make the reference two-way (an inverse field on ${target.apiId}) only if editors or queries need the link from there`,
          target: fieldTarget(field),
          modelId,
          fieldId: field.id,
          ...(free
            ? {
                fix: {
                  title: `Add ${target.apiId}.${inverseApiId} as the inverse of ${fieldTarget(field)}`,
                  ops: [
                    {
                      op: "addField",
                      modelId: target.id,
                      field: {
                        id: newId("fld"),
                        apiId: inverseApiId,
                        displayName: humanizeApiId(model.pluralApiId),
                        type: "reference",
                        list: true,
                        required: false,
                        unique: false,
                        localized: false,
                        visibility: "readWrite",
                        filterable: false,
                        searchable: false,
                        config: {
                          allowedModelIds: [model.id],
                          inverseOf: { modelId: model.id, fieldId: field.id },
                        },
                      },
                    },
                  ],
                },
              }
            : {}),
        });
      }
    }

    const referenceTargets = [
      ...new Set(
        model.fields
          .filter((field) => field.type === "reference")
          .flatMap((field) => field.config?.allowedModelIds ?? [])
          .filter((id) => modelsById.get(id)?.kind !== "component"),
      ),
    ];

    for (const field of model.fields) {
      const target = fieldTarget(field);
      const fieldId = field.id;

      if (
        FILTER_CANDIDATES[field.type] &&
        !field.filterable &&
        model.kind === "model" &&
        (field.type === "slug" || (count ?? 0) >= LARGE_MODEL_ENTRIES)
      ) {
        add("filterable-candidate", {
          message:
            field.type === "slug"
              ? `${target} is a slug but isn't filterable, so entries can't be looked up by it`
              : `${target} (${field.type}) isn't filterable, and ${model.apiId} has ${count}+ entries`,
          hint: "Make it filterable so the API can filter and sort by it with an index instead of refusing the query",
          target,
          modelId,
          fieldId,
          ...(filterable < MAX_FILTERABLE_FIELDS_PER_MODEL
            ? {
                fix: {
                  title: `Make ${target} filterable`,
                  ops: [{ op: "updateField", modelId, fieldId, patch: { filterable: true } }],
                },
              }
            : {}),
        });
      }

      if (field.unique && !IDENTIFIER_TYPES[field.type] && !IDENTIFIER_NAME.test(field.apiId)) {
        add("unique-semantics", {
          message: `${target} (${field.type}) is unique, so no two published entries may share it`,
          hint: "Uniqueness suits identifiers like slugs, SKUs or emails; for names and titles it blocks publishing look-alikes. Use a slug field for uniqueness instead",
          target,
          modelId,
          fieldId,
          fix: {
            title: `Make ${target} not unique`,
            ops: [{ op: "updateField", modelId, fieldId, patch: { unique: false } }],
          },
        });
      }

      if (field.unique && field.localized) {
        add("localized-unique", {
          message: `${target} is unique and localized: values are unique within each locale only`,
          hint: "Identifiers usually work across locales: make the field not localized, or keep it if each locale needs its own value (like localized slugs)",
          target,
          modelId,
          fieldId,
        });
      }

      if (!CAMEL_CASE.test(field.apiId)) {
        const apiId = toFieldApiId(humanizeApiId(field.apiId));
        add("naming", {
          message: `${target} isn't camelCase like the other field names`,
          hint: `Rename it ${apiId}; API clients that use the old name need updating`,
          target,
          modelId,
          fieldId,
          ...(apiId && !model.fields.some((other) => other.apiId === apiId)
            ? {
                fix: {
                  title: `Rename ${target} to ${apiId}`,
                  ops: [{ op: "updateField", modelId, fieldId, patch: { apiId } }],
                },
              }
            : {}),
        });
      }

      if (
        field.type === "richText" &&
        (field.config?.allowedModelIds ?? []).length === 0 &&
        referenceTargets.length > 0
      ) {
        const names = referenceTargets.map((id) => modelsById.get(id)?.apiId ?? id);
        add("rich-text-embeds", {
          message: `${target} can't embed entries, though ${model.apiId} references ${names.join(", ")}`,
          hint: `Allow embedding ${names.join(", ")} so editors can link them inline`,
          target,
          modelId,
          fieldId,
          fix: {
            title: `Let ${target} embed ${names.join(", ")}`,
            ops: [
              {
                op: "updateField",
                modelId,
                fieldId,
                patch: { config: { ...field.config, allowedModelIds: referenceTargets } },
              },
            ],
          },
        });
      }

      const requiredSometimes = field.required || field.config?.requiredWhen !== undefined;
      if (
        requiredSometimes &&
        field.visibility !== "readWrite" &&
        field.initialValue === undefined
      ) {
        add("required-not-editable", {
          severity: field.visibility === "hidden" ? "error" : "warning",
          message: `${target} is required but ${field.visibility === "hidden" ? "hidden from" : `${field.visibility === "readOnly" ? "read-only" : "API-only"} in`} the Studio, so editors can't publish without an API client filling it`,
          hint: "Give it an initial value, make it editable, or make it optional",
          target,
          modelId,
          fieldId,
          fix: {
            title: `Make ${target} editable`,
            ops: [{ op: "updateField", modelId, fieldId, patch: { visibility: "readWrite" } }],
          },
        });
      }

      // Hierarchies build paths from the tree; a slug that is a path itself gives its last segment.
      if (
        model.hierarchical &&
        hierarchySlugField(model)?.id === field.id &&
        field.config?.slugTemplate?.includes("/")
      ) {
        add("slug-path-in-hierarchy", {
          message: `${target}'s template makes slugs with "/", but ${model.apiId} is hierarchical: an entry's path is built from its ancestors, and uses only the last segment of each slug`,
          hint: 'Take the "/" parts out of the template and let parent entries build the path, or turn the hierarchy off',
          target,
          modelId,
          fieldId,
        });
      }

      // Deprecation (FS-08): a field on its way out shouldn't be something entries depend on.
      if (field.deprecated) {
        const dependants = [
          ...(field.required ? ["it's required to publish"] : []),
          ...(model.titleFieldId === field.id ? ["it's the title field"] : []),
          ...model.fields
            .filter(
              (other) =>
                other.config?.slugSourceFieldId === field.id ||
                other.config?.slugTemplate?.includes(field.id) ||
                conditionFieldIds(other).includes(field.id),
            )
            .map((other) => `${model.apiId}.${other.apiId} is built or shown from it`),
        ];
        if (dependants.length > 0) {
          add("deprecated-in-use", {
            message: `${target} is deprecated, but ${dependants.join("; ")}`,
            hint: "Make it optional and move what depends on it to its replacement before removing it",
            target,
            modelId,
            fieldId,
            ...(field.required
              ? {
                  fix: {
                    title: `Make ${target} optional`,
                    ops: [{ op: "updateField", modelId, fieldId, patch: { required: false } }],
                  },
                }
              : {}),
          });
        }
      }

      for (const sourceId of new Set(conditionFieldIds(field))) {
        const source = model.fields.find((other) => other.id === sourceId);
        if (!source || source.visibility === "readWrite") continue;
        add("condition-not-editable", {
          message: `${target} depends on ${model.apiId}.${source.apiId}, which editors can't change in the Studio (${source.visibility})`,
          hint: "Make the field the condition reads editable, or base the condition on another field",
          target,
          modelId,
          fieldId,
        });
      }

      if (field.required && field.config?.requiredWhen) {
        const { requiredWhen: _redundant, ...config } = field.config;
        add("condition-redundant", {
          message: `${target} is always required, so its "required when" condition has no effect`,
          hint: "Remove the condition, or make the field optional so the condition decides",
          target,
          modelId,
          fieldId,
          fix: {
            title: `Remove ${target}'s required-when condition`,
            ops: [
              {
                op: "updateField",
                modelId,
                fieldId,
                patch: { config: Object.keys(config).length > 0 ? config : null },
              },
            ],
          },
        });
      }

      // Localized components (docs/LOCALIZATION.md): a localized component field copies whole
      // items per locale, so inner `localized` flags change nothing there.
      if (field.type === "component" && field.localized) {
        const below = componentsBelow(field, modelsById);
        const inner = below.flatMap((component) =>
          component.fields
            .filter((candidate) => candidate.localized)
            .map((candidate) => `${component.apiId}.${candidate.apiId}`),
        );
        if (inner.length > 0) {
          add("localized-inner-ignored", {
            message: `${target} is localized, so each locale has its own items: the localized flag of ${inner.join(", ")} has no effect in it`,
            hint: "That's fine where the component is also used by shared component fields. Otherwise make the field shared (not localized) to share the items and translate only those inner fields",
            target,
            modelId,
            fieldId,
          });
        }
        const hasText = below.some((component) =>
          component.fields.some((candidate) => TEXT_TYPES[candidate.type]),
        );
        if (!hasText) {
          add("localized-component-without-text", {
            message: `${target} is localized, but its components have no text to translate: each locale keeps its own copy of the same items`,
            hint: "Make the field shared (not localized) so every locale uses the same items; localize inner fields that need translating",
            target,
            modelId,
            fieldId,
            fix: {
              title: `Share ${target}'s items across locales`,
              ops: [{ op: "updateField", modelId, fieldId, patch: { localized: false } }],
            },
          });
        }
      }
    }

    const requiredBare = model.fields.filter(
      (field) => field.required && field.initialValue === undefined,
    );
    if (requiredBare.length > 0 && count !== undefined && count > 0) {
      add("required-without-initial", {
        message: `${model.apiId} has ${count === 1 ? "an entry" : `${count} entries`}, and ${requiredBare.map((field) => field.apiId).join(", ")} ${requiredBare.length === 1 ? "is" : "are"} required without an initial value`,
        hint: "Entries saved before a field became required may lack a value and can't be republished until someone fills it; give new required fields an initial value",
        target: model.apiId,
        modelId,
      });
    }
    if (model.kind === "component" && !usedComponents.has(model.id)) {
      add("unused-component", {
        message: `No field uses the component ${model.apiId}`,
        hint: "Add it to a component field, or delete it",
        target: model.apiId,
        modelId,
        fix: { title: `Delete component ${model.apiId}`, ops: [{ op: "deleteModel", modelId }] },
      });
    }
  }

  for (const enumeration of snapshot.enumerations) {
    if (!PASCAL_CASE.test(enumeration.apiId)) {
      const apiId = toModelApiId(humanizeApiId(enumeration.apiId));
      add("naming", {
        message: `Enumeration ${enumeration.apiId} isn't PascalCase like the other type names`,
        hint: `Rename it ${apiId}; API clients that use the old name need updating`,
        target: enumeration.apiId,
        enumerationId: enumeration.id,
        ...(!takenNames.has(apiId)
          ? {
              fix: {
                title: `Rename ${enumeration.apiId} to ${apiId}`,
                ops: [{ op: "updateEnumeration", enumerationId: enumeration.id, patch: { apiId } }],
              },
            }
          : {}),
      });
    }
    const styles = new Set(enumeration.values.map((value) => caseStyle(value.apiId)));
    if (styles.size > 1) {
      add("naming", {
        message: `Values of ${enumeration.apiId} mix naming styles (${enumeration.values.map((value) => value.apiId).join(", ")})`,
        hint: "Pick one style for the values, like camelCase or UPPER_CASE; renaming a value changes what the API returns",
        target: enumeration.apiId,
        enumerationId: enumeration.id,
      });
    }
    if (!usedEnumerations.has(enumeration.id)) {
      add("unused-enumeration", {
        message: `No enum field uses the enumeration ${enumeration.apiId}`,
        hint: "Use it in an enum field, or delete it",
        target: enumeration.apiId,
        enumerationId: enumeration.id,
        fix: {
          title: `Delete enumeration ${enumeration.apiId}`,
          ops: [{ op: "deleteEnumeration", enumerationId: enumeration.id }],
        },
      });
    }
  }

  for (const taxonomy of snapshot.taxonomies ?? []) {
    if (usedTaxonomies.has(taxonomy.id)) continue;
    add("unused-taxonomy", {
      message: `No taxonomy field uses the taxonomy ${taxonomy.apiId}`,
      hint: "Add a taxonomy field that uses it, or delete it (its terms go with it)",
      target: taxonomy.apiId,
      taxonomyId: taxonomy.id,
      fix: {
        title: `Delete taxonomy ${taxonomy.apiId} and its terms`,
        ops: [{ op: "deleteTaxonomy", taxonomyId: taxonomy.id }],
      },
    });
  }

  return findings
    .map((finding, index) => ({ finding, index }))
    .sort(
      (a, b) =>
        SEVERITY_ORDER[a.finding.severity] - SEVERITY_ORDER[b.finding.severity] ||
        a.index - b.index,
    )
    .map(({ finding }) => finding);
}

/** Types an editor translates: a component without them has nothing to localize. */
const TEXT_TYPES: Partial<Record<FieldType, true>> = {
  string: true,
  text: true,
  markdown: true,
  richText: true,
};

/** The component models a component field can hold, at any depth. */
function componentsBelow(field: FieldDef, modelsById: ReadonlyMap<string, ModelDef>): ModelDef[] {
  const found = new Map<string, ModelDef>();
  const visit = (current: FieldDef) => {
    for (const id of current.config?.allowedComponentIds ?? []) {
      const component = modelsById.get(id);
      if (!component || found.has(id)) continue;
      found.set(id, component);
      for (const inner of component.fields) if (inner.type === "component") visit(inner);
    }
  };
  visit(field);
  return [...found.values()];
}

/** The longest chain of components below `model`, as apiIds starting with the model's own. */
function deepestComponentChain(
  model: ModelDef,
  modelsById: ReadonlyMap<string, ModelDef>,
): string[] {
  const walk = (current: ModelDef, seen: ReadonlySet<string>): string[] => {
    let deepest: string[] = [];
    for (const field of current.fields) {
      if (field.type !== "component") continue;
      for (const id of field.config?.allowedComponentIds ?? []) {
        const child = modelsById.get(id);
        if (!child || seen.has(id)) continue;
        const chain = walk(child, new Set([...seen, id]));
        if (chain.length > deepest.length) deepest = chain;
      }
    }
    return [current.apiId, ...deepest];
  };
  return walk(model, new Set([model.id]));
}

/** The naming style of an apiId, to spot enumerations whose values mix styles. */
function caseStyle(apiId: string): string {
  if (/^[A-Z0-9_]+$/.test(apiId)) return "upper";
  if (apiId.includes("_")) return "snake";
  if (/^[A-Z]/.test(apiId)) return "pascal";
  return "camel";
}

function fixApplies(snapshot: SchemaSnapshot, ops: SchemaOp[]): boolean {
  try {
    applyOps(snapshot, ops);
    return true;
  } catch {
    return false;
  }
}

/** Counts per severity, for summaries. */
export function lintSummary(
  findings: readonly SchemaLintFinding[],
): Record<SchemaLintSeverity, number> {
  const summary: Record<SchemaLintSeverity, number> = { error: 0, warning: 0, info: 0 };
  for (const finding of findings) summary[finding.severity] += 1;
  return summary;
}
