import type { ModelDef, RichTextNode, SchemaSnapshot } from "@tessera-cms/core";
import type { DocumentData } from "./bundle";
import { isRecord } from "./guards";

/** New ids for a bundle's entry and asset ids; undefined drops the link. */
export interface LinkMaps {
  entry(id: string): string | undefined;
  asset(id: string): string | undefined;
  /** Taxonomy term ids; without it, term values stay as they are. */
  term?(id: string): string | undefined;
}

function mapRichText(node: RichTextNode, entry: LinkMaps["entry"]): RichTextNode | undefined {
  if (node.type === "embed") {
    const id = typeof node.attrs?.entryId === "string" ? entry(node.attrs.entryId) : undefined;
    return id ? { ...node, attrs: { ...node.attrs, entryId: id } } : undefined;
  }
  if (!node.content) return node;
  return {
    ...node,
    content: node.content.flatMap((child) => mapRichText(child, entry) ?? []),
  };
}

/**
 * Document data (keyed by apiId, as in bundles) with every reference, rich text embed and asset
 * id mapped through `maps`, inside components too. Links that map to nothing are dropped: a
 * single reference is left out, a list loses the item, an embed its node.
 */
export function mapLinks(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: DocumentData,
  maps: LinkMaps,
): DocumentData {
  const result: DocumentData = {};
  for (const [key, value] of Object.entries(data)) {
    const field = model.fields.find((candidate) => candidate.apiId === key);
    if (!field || value === null || value === undefined) {
      result[key] = value;
      continue;
    }
    const one = (item: unknown): unknown => {
      switch (field.type) {
        case "reference":
          return typeof item === "string" ? maps.entry(item) : undefined;
        case "asset":
          return typeof item === "string" ? maps.asset(item) : undefined;
        case "taxonomy":
          return typeof item === "string" && maps.term ? maps.term(item) : item;
        case "richText":
          return isRecord(item) && typeof item.type === "string"
            ? mapRichText(item as unknown as RichTextNode, maps.entry)
            : item;
        case "component": {
          if (!isRecord(item) || typeof item.component !== "string" || !isRecord(item.data))
            return item;
          const component = snapshot.models.find(
            (candidate) => candidate.kind === "component" && candidate.apiId === item.component,
          );
          // `{ ...item }` keeps the item's id (docs/LOCALIZATION.md).
          return component
            ? { ...item, data: mapLinks(component, snapshot, item.data, maps) }
            : item;
        }
        default:
          return item;
      }
    };
    if (field.list && Array.isArray(value)) {
      result[key] = value.map(one).filter((item) => item !== undefined);
    } else {
      const mapped = one(value);
      if (mapped !== undefined) result[key] = mapped;
    }
  }
  return result;
}

/** The entry, asset and term ids document data links to, inside components too, in order. */
export function collectLinks(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: DocumentData,
): { entries: string[]; assets: string[]; terms: string[] } {
  const links = { entries: [] as string[], assets: [] as string[], terms: [] as string[] };
  mapLinks(model, snapshot, data, {
    entry: (id) => {
      links.entries.push(id);
      return id;
    },
    asset: (id) => {
      links.assets.push(id);
      return id;
    },
    term: (id) => {
      links.terms.push(id);
      return id;
    },
  });
  return links;
}
