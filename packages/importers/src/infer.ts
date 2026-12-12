import type { FieldDef, FieldType, ModelDef } from "@tessera-cms/core";
import { isRecord } from "./guards";
import type { SchemaMapping } from "./importer";
import { SchemaBuilder } from "./schemaBuilder";

/**
 * Infers models from sample documents: every key becomes a field whose type fits all the values
 * seen for it. Nested objects become components, arrays list fields. Sources add their own
 * object shapes (Sanity's references, slugs and images) through `InferRules`.
 */

/** What a value (or every item of a list) is. */
export type Shape =
  | { kind: "scalar"; type: FieldType }
  | { kind: "reference"; targets: Set<string> }
  | { kind: "asset"; image: boolean }
  | { kind: "richText" }
  | { kind: "component"; names: Set<string> }
  | { kind: "json" };

export interface InferRules {
  /** The shape of a special object (a reference, an image), or undefined for plain objects. */
  objectShape?(value: Record<string, unknown>): Shape | undefined;
  /** Whether an array is rich text rather than a list. */
  isRichText?(value: unknown[]): boolean;
  /** The component a plain object is a sample of. */
  componentName(parent: string, key: string, value: Record<string, unknown>): string;
  /** Keys that aren't content, like Sanity's `_id`. */
  skipKey?(key: string): boolean;
  /**
   * A value the source keeps per locale (Sanity's internationalized arrays), by locale code;
   * undefined for other values. A field whose values all are becomes a localized field.
   */
  localizedValues?(value: unknown): Record<string, unknown> | undefined;
}

export interface InferredField {
  field: FieldDef;
  shape: Shape;
}

export interface InferredType {
  model: ModelDef;
  fields: Map<string, InferredField>;
}

const DATETIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:?\d{2})$/;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const URL_PATTERN = /^https?:\/\/\S+$/;
const COLOR = /^#([0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/;
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function stringType(key: string, values: string[]): FieldType {
  if (values.length === 0) return "string";
  const all = (pattern: RegExp) => values.every((value) => pattern.test(value));
  if (all(DATETIME)) return "datetime";
  if (all(DATE)) return "date";
  if (all(EMAIL)) return "email";
  if (all(URL_PATTERN)) return "url";
  if (all(COLOR)) return "color";
  if (/slug/i.test(key) && all(SLUG)) return "slug";
  if (values.some((value) => value.length > 200 || value.includes("\n"))) return "text";
  return "string";
}

/** One shape for every value seen for a key; JSON when they disagree. */
function mergeShapes(shapes: Shape[]): Shape {
  const [first, ...rest] = shapes;
  if (!first) return { kind: "json" };
  let merged: Shape = first;
  for (const shape of rest) {
    if (merged.kind !== shape.kind) return { kind: "json" };
    if (merged.kind === "scalar" && shape.kind === "scalar" && merged.type !== shape.type) {
      const numbers = new Set([merged.type, shape.type]);
      if (numbers.has("int") && numbers.has("float") && numbers.size === 2) {
        merged = { kind: "scalar", type: "float" };
      } else return { kind: "json" };
    }
    if (merged.kind === "reference" && shape.kind === "reference") {
      merged = { kind: "reference", targets: new Set([...merged.targets, ...shape.targets]) };
    }
    if (merged.kind === "component" && shape.kind === "component") {
      merged = { kind: "component", names: new Set([...merged.names, ...shape.names]) };
    }
    if (merged.kind === "asset" && shape.kind === "asset") {
      merged = { kind: "asset", image: merged.image && shape.image };
    }
  }
  return merged;
}

export class Inference {
  /** Samples by type name; models first, then components as they're found. */
  private readonly samples = new Map<
    string,
    { kind: "model" | "component"; rows: Record<string, unknown>[] }
  >();

  constructor(private readonly rules: InferRules) {}

  /** Adds a document of model `name`. */
  addDocument(name: string, document: Record<string, unknown>): void {
    this.addSample(name, "model", document);
  }

  private addSample(name: string, kind: "model" | "component", row: Record<string, unknown>) {
    let entry = this.samples.get(name);
    if (!entry) {
      entry = { kind, rows: [] };
      this.samples.set(name, entry);
    }
    entry.rows.push(row);
    for (const [key, value] of Object.entries(row)) {
      if (this.rules.skipKey?.(key)) continue;
      const perLocale = this.rules.localizedValues?.(value);
      for (const one of perLocale ? Object.values(perLocale) : [value]) {
        const items = Array.isArray(one) ? (this.rules.isRichText?.(one) ? [] : one) : [one];
        for (const item of items) {
          if (isRecord(item) && !this.rules.objectShape?.(item)) {
            this.addSample(this.rules.componentName(name, key, item), "component", item);
          }
        }
      }
    }
  }

  /** The shape of one value; undefined for null. */
  private shapeOf(parent: string, key: string, value: unknown): Shape | undefined {
    if (value === null || value === undefined) return undefined;
    if (typeof value === "string") return { kind: "scalar", type: "string" };
    if (typeof value === "number")
      return { kind: "scalar", type: Number.isInteger(value) ? "int" : "float" };
    if (typeof value === "boolean") return { kind: "scalar", type: "boolean" };
    if (!isRecord(value)) return { kind: "json" };
    const special = this.rules.objectShape?.(value);
    if (special) return special;
    return { kind: "component", names: new Set([this.rules.componentName(parent, key, value)]) };
  }

  /** Builds the schema, with each sampled type's model and its fields by source key. */
  build(builder = new SchemaBuilder()): {
    types: Map<string, InferredType>;
    builder: SchemaBuilder;
  } {
    const types = new Map<string, InferredType>();
    for (const [name, { kind }] of this.samples) {
      types.set(name, { model: builder.model(name, { kind }), fields: new Map() });
    }
    for (const [name, { rows }] of this.samples) {
      const type = types.get(name);
      if (!type) continue;
      const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter(
        (key) => !this.rules.skipKey?.(key),
      );
      for (const key of keys) {
        const raw = rows
          .map((row) => row[key])
          .filter((value) => value !== null && value !== undefined);
        // Values kept per locale: the field is localized, its shape that of each locale's value.
        const localized =
          raw.length > 0 && raw.every((value) => this.rules.localizedValues?.(value) !== undefined);
        const values = localized
          ? raw
              .flatMap((value) => Object.values(this.rules.localizedValues?.(value) ?? {}))
              .filter((value) => value !== null && value !== undefined)
          : raw;
        const list = values.some(Array.isArray);
        let shape: Shape;
        let isList = list;
        if (
          list &&
          values.every((value) => Array.isArray(value) && this.rules.isRichText?.(value))
        ) {
          shape = { kind: "richText" };
          isList = false;
        } else {
          const items = values.flatMap((value) => (Array.isArray(value) ? value : [value]));
          const shapes = items.flatMap((item) => {
            const itemShape = Array.isArray(item)
              ? { kind: "json" as const }
              : this.shapeOf(name, key, item);
            return itemShape ? [itemShape] : [];
          });
          shape = shapes.length > 0 ? mergeShapes(shapes) : { kind: "scalar", type: "string" };
          if (shape.kind === "scalar" && shape.type === "string") {
            shape = {
              kind: "scalar",
              type: stringType(
                key,
                items.filter((item): item is string => typeof item === "string"),
              ),
            };
          }
          if (shape.kind === "json") isList = false;
        }
        const displayName = key.replace(/^_+/, "") || key;
        let field: FieldDef;
        switch (shape.kind) {
          case "scalar":
            field = builder.field(type.model, key, shape.type, {
              list: isList,
              displayName,
              localized,
            });
            break;
          case "richText":
            field = builder.field(type.model, key, "richText", {
              displayName,
              embeds: true,
              localized,
            });
            break;
          case "asset":
            field = builder.field(type.model, key, "asset", {
              list: isList,
              displayName,
              localized,
              ...(shape.image ? { mimeTypes: ["image/*"] } : {}),
            });
            break;
          case "reference": {
            const targets = [...shape.targets].flatMap((target) => {
              const model = types.get(target)?.model;
              return model && model.kind !== "component" ? [model] : [];
            });
            field = builder.field(type.model, key, "reference", {
              list: isList,
              displayName,
              localized,
              targets: targets.length > 0 ? targets : "any",
            });
            break;
          }
          case "component": {
            const components = [...shape.names].flatMap((component) => {
              const model = types.get(component)?.model;
              return model ? [model] : [];
            });
            // A component inside itself can't be modeled; such data stays JSON.
            field = components.some((component) => component === type.model)
              ? builder.field(type.model, key, "json", { displayName, localized })
              : builder.field(type.model, key, "component", {
                  list: isList,
                  displayName,
                  localized,
                  components,
                });
            if (field.type === "json") shape = { kind: "json" };
            break;
          }
          case "json":
            field = builder.field(type.model, key, "json", { displayName, localized });
            break;
        }
        type.fields.set(key, { field, shape });
      }
    }
    return { types, builder };
  }
}

const pascal = (key: string) => key.charAt(0).toUpperCase() + key.slice(1);

const GENERIC_RULES: InferRules = {
  objectShape: (value) =>
    typeof value.lat === "number" &&
    (typeof value.lng === "number" || typeof value.lon === "number")
      ? { kind: "scalar", type: "location" }
      : undefined,
  componentName: (parent, key) => `${parent}${pascal(key)}`,
};

/** Naive English singular, for a model named after a collection key: `posts` → `post`. */
const singular = (word: string) =>
  word
    .replace(/ies$/, "y")
    .replace(/(ss|x|ch|sh)es$/, "$1")
    .replace(/([^s])s$/, "$1");

/**
 * Infers models from a JSON sample: an array of objects is one model; an object whose values
 * are arrays of objects is one model per key (`{ posts: [...], authors: [...] }`); any other
 * object is one sample of a model named `name`.
 */
export function inferSchemaFromJson(sample: unknown, name = "Item"): SchemaMapping {
  const inference = new Inference(GENERIC_RULES);
  const rowsOf = (value: unknown) => (Array.isArray(value) ? value.filter(isRecord) : []);
  if (Array.isArray(sample)) {
    for (const row of rowsOf(sample)) inference.addDocument(name, row);
  } else if (isRecord(sample)) {
    const collections = Object.entries(sample).filter(([, value]) => rowsOf(value).length > 0);
    if (collections.length > 0) {
      for (const [key, value] of collections) {
        for (const row of rowsOf(value)) inference.addDocument(pascal(singular(key)), row);
      }
    } else inference.addDocument(name, sample);
  } else {
    throw new Error("A JSON sample must be an object or an array of objects");
  }
  return { schema: inference.build().builder.build(), warnings: [] };
}

const typeName = (value: Record<string, unknown>): string | undefined => {
  const type = Array.isArray(value["@type"]) ? value["@type"][0] : value["@type"];
  return typeof type === "string" ? type.replace(/^.*[/#:]/, "") : undefined;
};

const JSON_LD_RULES: InferRules = {
  skipKey: (key) => key.startsWith("@"),
  componentName: (parent, key, value) => typeName(value) ?? `${parent}${pascal(key)}`,
};

/**
 * Infers models from structured data (JSON-LD) found on a web page: one model per `@type` of the
 * top-level objects (`@graph` items included), nested typed objects as components.
 */
export function inferSchemaFromJsonLd(objects: readonly unknown[]): SchemaMapping {
  const inference = new Inference(JSON_LD_RULES);
  const roots = objects.flatMap((object) =>
    isRecord(object) && Array.isArray(object["@graph"]) ? object["@graph"] : [object],
  );
  let count = 0;
  for (const root of roots) {
    if (!isRecord(root)) continue;
    const name = typeName(root);
    if (!name) continue;
    inference.addDocument(name, root);
    count++;
  }
  if (count === 0) throw new Error("The structured data has no objects with a @type");
  return { schema: inference.build().builder.build(), warnings: [] };
}
