import {
  type FieldDef,
  isInverseField,
  type ModelDef,
  type SchemaSnapshot,
  variantFields,
} from "@tessera-cms/core";
import { type Declarations, literal, tsDoc } from "./typegenEmit";

/**
 * Content types: every model, component and enumeration in the shape the REST API, webhooks and
 * exports use (docs/CONTENT-API.md#rest-api). An entry is a `RestEntry` with its fields under
 * `fields`; component items are `{ id, component, data }`; references, assets and taxonomy
 * terms are ids, or with `populate` the entries, assets and terms themselves.
 */

/** The rich text AST, for content types and for the `json` of rich text in operations. */
export const RICH_TEXT_TYPES = `/** A node of a rich text document: ProseMirror JSON (docs/CONTENT-API.md#queries). */
export interface RichTextNode {
  type: string;
  text?: string;
  attrs?: { [key: string]: unknown };
  marks?: { type: string; attrs?: { [key: string]: unknown } }[];
  content?: RichTextNode[];
}

/**
 * A rich text value. Embeds are nodes too (docs/RICH-TEXT.md): \`RichTextEntryEmbed\`,
 * \`RichTextAssetEmbed\` and \`RichTextComponentEmbed\`. Render it with the React or Solid
 * \`RichText\` component of \`@tessera-cms/client\`, or \`richTextToHtml\`.
 */
export interface RichTextDocument extends RichTextNode {
  type: "doc";
}

/** An embedded entry; the field's \`references\` hold the entries. */
export interface RichTextEntryEmbed extends RichTextNode {
  type: "embed";
  attrs: { entryId: string };
}

/** An embedded asset; the field's \`assets\` hold the files. */
export interface RichTextAssetEmbed extends RichTextNode {
  type: "assetEmbed";
  attrs: { assetId: string; alt?: string | null; caption?: string | null };
}

/** An embedded component item, a block or inline; the field's \`components\` hold them typed. */
export interface RichTextComponentEmbed extends RichTextNode {
  type: "componentEmbed" | "inlineComponentEmbed";
  attrs: { id: string | null; component: string; data: { [key: string]: unknown } };
}`;

/** Helper types every content section starts with; they don't depend on the schema. */
const HELPERS = `/** How many levels \`populate\` expanded: 0 leaves references, assets and terms as ids. */
export type PopulateDepth = 0 | 1 | 2;

/** The depth references of an entry read at depth \`D\` are expanded to. */
export type Shallower<D extends PopulateDepth> = [0, 0, 1][D];

/** A location field's value. */
export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * A color field's value as the REST API reads it (webhooks and exports carry its \`hex\`; writes
 * take either).
 */
export interface ColorValue {
  /** \`#rrggbb\`, or \`#rrggbbaa\` when not fully opaque. */
  hex: string;
  /** Red, green and blue 0-255, alpha 0-1. */
  rgba: { r: number; g: number; b: number; a: number };
  /** A CSS color, like \`rgb(30 41 59 / 0.5)\`. */
  css: string;
}

/** An asset as \`populate\` expands it. */
export interface RestAsset {
  id: string;
  fileName: string;
  mimeType: string;
  /** Bytes. */
  size: number;
  width: number | null;
  height: number | null;
  /** In the first of the requested locales that has one. */
  alt: string | null;
  title: string | null;
  /** The library folder's path, like \`Marketing/Banners\`; null in the root. */
  folder: string | null;
  tags: string[];
  /** Whether \`url\` is a signed URL that expires. */
  private: boolean;
  url: string;
}

/** A taxonomy term as \`populate\` expands it. */
export interface RestTerm {
  id: string;
  apiId: string;
  name: string;
  /** The term apiIds from the root down, like \`tech/web/frontend\`. */
  path: string;
}

/** A record of a remote source (docs/REMOTE-CONTENT.md); \`record\` is there with \`populate\`. */
export interface ExternalReference {
  source: string;
  type: string;
  id: string;
  label?: string;
  record?: unknown;
}

/** A variant of an entry (docs/VARIANTS.md). */
export interface RestVariant {
  id: string;
  name: string | null;
  segments: string[];
  updatedAt: string | null;
  publishedAt: string | null;
  localizations: string[];
}

/** An entry as the REST API returns it: system fields, and its own fields under \`fields\`. */
export interface RestEntry<TModel extends string = string, TFields = { [field: string]: unknown }> {
  id: string;
  /** The model's apiId. */
  model: TModel;
  stage: string;
  /** The first locale of the requested chain. */
  locale: string;
  createdAt: string | null;
  updatedAt: string | null;
  publishedAt: string | null;
  /** The locales the entry has content in. */
  localizations: string[];
  /** The stages the entry exists in. */
  documentInStages: string[];
  fields: TFields;
}

/** A reference: the entry's id, or with \`populate\` the entry (an id when it can't be read). */
export type EntryRef<TEntry, D extends PopulateDepth> = D extends 0 ? string : string | TEntry;

/** An asset field's value: the asset's id, or with \`populate\` the asset. */
export type AssetRef<D extends PopulateDepth> = D extends 0 ? string : RestAsset;

/** A taxonomy field's value: the term's id, or with \`populate\` the term. */
export type TermRef<D extends PopulateDepth> = D extends 0 ? string : RestTerm;`;

const lowerFirst = (name: string) => name.charAt(0).toLowerCase() + name.slice(1);

/**
 * The stage the generated types read: `DRAFT` (any field may be empty) or `PUBLISHED`, where
 * the fields `filledWhenPublished` picks are non-null.
 */
export type TypegenStage = "DRAFT" | "PUBLISHED";

/** Field types whose single value can read as null though it's stored: the target may be gone. */
const MAY_DANGLE: Partial<Record<FieldDef["type"], true>> = {
  reference: true,
  asset: true,
  taxonomy: true,
};

/**
 * Whether a read of a published entry always has a value in `field`: publishing checked that
 * it's set, and nothing empties it in a read. Not when it's localized (a locale chain without a
 * published locale reads null), shown only under a condition (`showWhen`: hidden fields aren't
 * required), an inverse, remote or external reference field, or a single reference, asset or
 * taxonomy term (its target can be unpublished, deleted or unreadable; lists drop those items).
 */
export function filledWhenPublished(field: FieldDef): boolean {
  return (
    field.required &&
    !field.localized &&
    field.config?.showWhen === undefined &&
    !isInverseField(field) &&
    field.type !== "remote" &&
    field.type !== "externalReference" &&
    (field.list || !MAY_DANGLE[field.type])
  );
}

/** The fields `filledWhenPublished` picks, by model (and component) apiId. */
export const filledFields = (snapshot: SchemaSnapshot): Map<string, Set<string>> =>
  new Map(
    snapshot.models.map((model) => [
      model.apiId,
      new Set(model.fields.filter(filledWhenPublished).map((field) => field.apiId)),
    ]),
  );

/**
 * Adds the content types of `snapshot` to `out`; `scalars` maps Date, DateTime and Json. For
 * `PUBLISHED`, the fields `filledWhenPublished` picks aren't nullable.
 */
export function addContentTypes(
  snapshot: SchemaSnapshot,
  out: Declarations,
  scalars: Readonly<Record<string, string>>,
  stage: TypegenStage = "DRAFT",
): void {
  const published = stage === "PUBLISHED";
  const models = new Map(snapshot.models.map((model) => [model.id, model]));
  const enumerations = new Map(snapshot.enumerations.map((e) => [e.id, e]));

  // Whether a model's types take the populate depth: they hold references, assets or terms,
  // directly or in their components (components can't contain themselves).
  const depthAware = new Map<string, boolean>();
  const usesDepth = (model: ModelDef): boolean => {
    const known = depthAware.get(model.id);
    if (known !== undefined) return known;
    depthAware.set(model.id, false);
    const uses = model.fields.some(
      (field) =>
        field.type === "reference" ||
        field.type === "asset" ||
        field.type === "taxonomy" ||
        (field.type === "component" &&
          (field.config?.allowedComponentIds ?? []).some((id) => {
            const component = models.get(id);
            return component ? usesDepth(component) : false;
          })),
    );
    depthAware.set(model.id, uses);
    return uses;
  };
  const params = (model: ModelDef) => (usesDepth(model) ? "<D extends PopulateDepth = 0>" : "");
  const args = (model: ModelDef, depth = "D") => (usesDepth(model) ? `<${depth}>` : "");

  const itemType = (field: FieldDef): string => {
    switch (field.type) {
      case "int":
      case "float":
        return "number";
      case "boolean":
        return "boolean";
      case "date":
        return scalars.Date ?? "string";
      case "datetime":
        return scalars.DateTime ?? "string";
      case "json":
        return scalars.Json ?? "unknown";
      case "location":
        return "LatLng";
      case "color":
        return "ColorValue";
      case "richText":
        return "RichTextDocument";
      case "enum": {
        const enumeration = enumerations.get(field.config?.enumerationId ?? "");
        return enumeration ? enumeration.apiId : "string";
      }
      case "reference": {
        const targets = (field.config?.allowedModelIds ?? []).flatMap((id) => {
          const model = models.get(id);
          return model ? [`${model.apiId}${args(model, "Shallower<D>")}`] : [];
        });
        return `EntryRef<${targets.join(" | ") || "never"}, D>`;
      }
      case "asset":
        return "AssetRef<D>";
      case "taxonomy":
        return "TermRef<D>";
      case "component": {
        const items = (field.config?.allowedComponentIds ?? []).flatMap((id) => {
          const component = models.get(id);
          return component ? [`${component.apiId}${args(component)}`] : [];
        });
        return items.join(" | ") || "never";
      }
      case "externalReference":
        return "ExternalReference";
      case "remote":
        return "unknown";
      default:
        return "string";
    }
  };

  const inverseNote = (field: FieldDef) => {
    const owner = models.get(field.config?.inverseOf?.modelId ?? "");
    const owning = owner?.fields.find((other) => other.id === field.config?.inverseOf?.fieldId);
    return (
      owner &&
      owning &&
      `Inverse of ${owner.apiId}.${owning.apiId}: the ${owner.pluralApiId} whose ${owning.apiId} references this entry.`
    );
  };

  const fieldLines = (fields: readonly FieldDef[]) =>
    fields
      .map((field) => {
        const notes = [
          field.description,
          [
            field.required && "Required to publish.",
            field.unique && "Unique.",
            field.localized && "Localized: read in the requested locale chain.",
            field.type === "code" && `Code (${field.config?.codeLanguage ?? "plaintext"}).`,
            // Two-way references: read from the owning entries; writing it saves them.
            inverseNote(field),
          ]
            .filter(Boolean)
            .join(" "),
          // FS-08: editors and IDEs strike the field through.
          field.deprecated && `@deprecated ${field.deprecationReason ?? "No longer supported."}`,
        ]
          .filter(Boolean)
          .join("\n\n");
        const item = itemType(field);
        const type = field.list ? `${item.includes(" ") ? `(${item})` : item}[]` : item;
        const nullable = !(published && filledWhenPublished(field));
        return `${tsDoc(notes, "  ")}  ${field.apiId}: ${type}${nullable ? " | null" : ""};`;
      })
      .join("\n");

  out.section("Content types (REST API, webhooks, exports)");
  out.add("PopulateDepth", HELPERS, "the content helper types");
  out.add("RichTextDocument", RICH_TEXT_TYPES, "the rich text types");

  for (const enumeration of snapshot.enumerations) {
    out.add(
      enumeration.apiId,
      enumTypeCode(
        enumeration.apiId,
        enumeration.values.map((value) => value.apiId),
      ),
      `enumeration ${enumeration.apiId}`,
    );
  }

  for (const model of snapshot.models) {
    const fieldsName = model.kind === "component" ? `${model.apiId}Data` : `${model.apiId}Fields`;
    const origin = `${model.kind} ${model.apiId}`;
    out.add(
      fieldsName,
      `${tsDoc(`The fields of ${model.kind === "component" ? "a" : "an entry of"} ${model.apiId}.`)}export interface ${fieldsName}${params(model)} {\n${fieldLines(model.fields)}\n}`,
      origin,
    );
    if (model.kind === "component") {
      out.add(
        model.apiId,
        `${tsDoc(model.description ?? `A ${model.displayName} item of a component field.`)}export interface ${model.apiId}${params(model)} {
  /** The item's stable id, the same in every locale. */
  id: string;
  component: ${literal(model.apiId)};
  data: ${fieldsName}${args(model)};
}`,
        origin,
      );
      continue;
    }
    const extra: string[] = [];
    if (model.hierarchical) {
      extra.push(
        "  /** Where the entry sits in the model's tree (docs/TAXONOMIES.md#hierarchies-mod-16). */",
        "  hierarchy?: { parent: string | null; ancestors: string[]; path: string | null };",
      );
    }
    const varying = variantFields(model);
    if (varying.length > 0) {
      const keys = varying.map((field) => literal(field.apiId)).join(" | ");
      const fields = `${fieldsName}${args(model)}`;
      // A variant sets some of the fields; the others read as null, required or not.
      const variantValues = published
        ? `{ [K in ${keys}]: ${fields}[K] | null }`
        : `Pick<${fields}, ${keys}>`;
      extra.push(
        "  /** The variant a read for `segments` shows; null when none matched. */",
        "  variant?: RestVariant | null;",
        "  /** The entry's variants, with `variants`. */",
        `  variants?: (RestVariant & { fields: ${variantValues} })[];`,
      );
    }
    const collection = lowerFirst(model.kind === "singleton" ? model.apiId : model.pluralApiId);
    const about = [
      model.description,
      `${model.kind === "singleton" ? "The singleton" : "An entry"} at \`/rest/v1/${collection}\`.`,
    ]
      .filter(Boolean)
      .join("\n\n");
    out.add(
      model.apiId,
      `${tsDoc(about)}export interface ${model.apiId}${params(model)}
  extends RestEntry<${literal(model.apiId)}, ${fieldsName}${args(model)}> {${extra.length > 0 ? `\n${extra.join("\n")}\n` : ""}}`,
      origin,
    );
  }

  const entryModels = snapshot.models.filter((model) => model.kind !== "component");
  out.add(
    "ContentModels",
    `${tsDoc("Every model's entry type by apiId, read at populate depth `D`.")}export interface ContentModels<D extends PopulateDepth = 0> {\n${entryModels
      .map((model) => `  ${model.apiId}: ${model.apiId}${args(model)};`)
      .join("\n")}\n}`,
    "the model map",
  );
  out.add(
    "RestCollections",
    `${tsDoc(
      "The REST API's collections and what they hold at populate depth 0, 1 and 2: pass it to `createRestClient<RestCollections>()` from `@tessera-cms/client`.",
    )}export type RestCollections = {\n${entryModels
      .map((model) => {
        const collection = lowerFirst(model.kind === "singleton" ? model.apiId : model.pluralApiId);
        const at = (depth: number) => `${model.apiId}${args(model, String(depth))}`;
        return `  ${collection}: [${at(0)}, ${at(1)}, ${at(2)}];`;
      })
      .join("\n")}\n};`,
    "the collection map",
  );
}

/** A string union of an enumeration's values. */
export const enumTypeCode = (name: string, values: readonly string[]) =>
  `export type ${name} = ${values.length > 0 ? values.map(literal).join(" | ") : "never"};`;
