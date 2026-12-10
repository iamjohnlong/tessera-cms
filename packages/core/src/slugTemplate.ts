import { slugify } from "./entryData";
import type { FieldDef, ModelDef, SchemaSnapshot } from "./schemaTypes";

/**
 * Slug templates (FT-04): a slug field built from other fields, like `{category.slug}/{title}`.
 * Stored by field id (`{fld_a.fld_b}/{fld_c}`), so renaming a field never breaks one; the Studio
 * and schema-as-code write them by apiId and convert. A placeholder names a field of the model,
 * or after a single reference to one model, a field of the entry it points to (two hops at most).
 * Each placeholder's value is slugified; literal text between them is kept, and `/` separates
 * path segments.
 */

/** Types a placeholder can read: values that read well in a URL. */
const TEMPLATE_VALUE_TYPES: Partial<Record<FieldDef["type"], true>> = {
  string: true,
  slug: true,
  int: true,
  float: true,
  enum: true,
  date: true,
  datetime: true,
};

/** References a path follows, at most. */
const MAX_HOPS = 2;

/** Literal text, or the fields a placeholder reads, one per hop (the last holds the value). */
export type SlugTemplatePiece = string | readonly FieldDef[];

type Parsed = { pieces: (string | string[])[] } | { problem: string };

/** Splits a template into literal text and placeholder paths, without resolving names. */
function parse(template: string): Parsed {
  const pieces: (string | string[])[] = [];
  let rest = template;
  while (rest.length > 0) {
    const open = rest.indexOf("{");
    const close = rest.indexOf("}");
    if (close !== -1 && (open === -1 || close < open)) {
      return { problem: 'A slug template has a "}" without its "{"' };
    }
    if (open === -1) {
      pieces.push(rest);
      break;
    }
    if (open > 0) pieces.push(rest.slice(0, open));
    const end = rest.indexOf("}", open);
    if (end === -1) return { problem: 'A slug template has a "{" without its "}"' };
    const path = rest.slice(open + 1, end).split(".");
    if (path.some((segment) => !/^[A-Za-z0-9_]+$/.test(segment))) {
      return { problem: `"{${rest.slice(open + 1, end)}}" isn't a field path like {title}` };
    }
    if (path.length > MAX_HOPS + 1) {
      return { problem: `A slug template follows at most ${MAX_HOPS} references` };
    }
    pieces.push(path);
    rest = rest.slice(end + 1);
  }
  if (!pieces.some((piece) => typeof piece !== "string")) {
    return { problem: "A slug template needs at least one {field}" };
  }
  return { pieces };
}

/**
 * Resolves a template's placeholders against `model`, by field id (`by: "id"`, the stored form)
 * or apiId. Returns the pieces, or the first problem.
 */
function resolve(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  template: string,
  by: "id" | "apiId",
): SlugTemplatePiece[] | { problem: string } {
  const parsed = parse(template);
  if ("problem" in parsed) return parsed;
  const pieces: SlugTemplatePiece[] = [];
  for (const piece of parsed.pieces) {
    if (typeof piece === "string") {
      pieces.push(piece);
      continue;
    }
    const chain: FieldDef[] = [];
    let current: ModelDef | undefined = model;
    for (const [index, name] of piece.entries()) {
      const field: FieldDef | undefined = current?.fields.find(
        (candidate) => candidate[by] === name,
      );
      const shown = `{${piece.join(".")}}`;
      if (!current || !field) {
        return {
          problem: `${shown} names a field that doesn't exist in ${current?.apiId ?? "it"}`,
        };
      }
      chain.push(field);
      if (index === piece.length - 1) {
        if (!TEMPLATE_VALUE_TYPES[field.type] || field.list) {
          return {
            problem: `${shown} reads a ${field.list ? "list" : field.type} field; a slug template reads single text, number, enum or date fields`,
          };
        }
        break;
      }
      const targets: string[] = field.config?.allowedModelIds ?? [];
      // An inverse field (inverse.ts) stores no value to follow.
      if (
        field.type !== "reference" ||
        field.list ||
        targets.length !== 1 ||
        field.config?.inverseOf
      ) {
        return {
          problem: `${shown}: only a single reference to one model can be followed in a slug template`,
        };
      }
      current = snapshot.models.find((candidate) => candidate.id === targets[0]);
    }
    pieces.push(chain);
  }
  return pieces;
}

/** The stored (id form) template's pieces, or the first problem with it. */
export function slugTemplatePieces(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  template: string,
): SlugTemplatePiece[] | { problem: string } {
  return resolve(model, snapshot, template, "id");
}

/** What's wrong with a slug field's template, for the schema's invariants. */
export function slugTemplateProblems(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  field: FieldDef,
): string[] {
  const template = field.config?.slugTemplate;
  if (template === undefined) return [];
  if (field.type !== "slug") return ["Only slug fields have a slug template"];
  const problems: string[] = [];
  if (field.config?.slugSourceFieldId !== undefined) {
    problems.push("A slug field is generated from a source field or a template, not both");
  }
  if (model.kind === "component") {
    problems.push(
      "Slug templates work on fields of models; components have no entries of their own",
    );
  }
  const pieces = slugTemplatePieces(model, snapshot, template);
  if ("problem" in pieces) return [...problems, pieces.problem];
  if (pieces.some((piece) => typeof piece !== "string" && piece[0]?.id === field.id)) {
    problems.push("A slug template can't read the slug itself");
  }
  return problems;
}

/** Converts between the stored form (ids) and the written form (apiIds) of a template. */
function convert(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  template: string,
  from: "id" | "apiId",
): { template: string } | { problem: string } {
  const pieces = resolve(model, snapshot, template, from);
  if ("problem" in pieces) return pieces;
  const to = from === "id" ? "apiId" : "id";
  return {
    template: pieces
      .map((piece) =>
        typeof piece === "string" ? piece : `{${piece.map((field) => field[to]).join(".")}}`,
      )
      .join(""),
  };
}

/** `{category.slug}/{title}` → `{fld_a.fld_b}/{fld_c}`, or what's wrong with it. */
export const slugTemplateFromApiIds = (
  model: ModelDef,
  snapshot: SchemaSnapshot,
  template: string,
) => convert(model, snapshot, template, "apiId");

/** The stored template as people write it; unchanged when a field it named is gone. */
export function slugTemplateToApiIds(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  template: string,
): string {
  const converted = convert(model, snapshot, template, "id");
  return "template" in converted ? converted.template : template;
}

/** Slugifies each `/`-separated segment and drops empty ones: `News & Views/Hi!` → `news-views/hi`. */
export function slugifyPath(text: string): string {
  return text
    .split("/")
    .map(slugify)
    .filter((segment) => segment.length > 0)
    .join("/");
}

/**
 * The slug a template makes, with `read` giving each placeholder's value (API data: the
 * value of the chain's last field, read through the references before it). Null when a
 * placeholder has no value, so a half-filled entry doesn't get a half-made slug.
 */
export function renderSlugTemplate(
  pieces: readonly SlugTemplatePiece[],
  read: (chain: readonly FieldDef[]) => unknown,
): string | null {
  let text = "";
  for (const piece of pieces) {
    if (typeof piece === "string") {
      text += piece;
      continue;
    }
    const value = read(piece);
    const part =
      typeof value === "string" ? value : typeof value === "number" ? String(value) : null;
    // A value that's already a path (a slug with `/`) keeps its segments.
    const slug = part === null ? "" : slugifyPath(part);
    if (slug === "") return null;
    text += slug;
  }
  const slug = slugifyPath(text);
  return slug === "" ? null : slug;
}
