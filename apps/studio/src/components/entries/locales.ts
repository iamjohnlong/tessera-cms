import type { FieldDef, SchemaSnapshot } from "@tessera-cms/core";

/** Languages written right to left; regional variants (ar-EG, he-IL) follow their language. */
const RTL_LANGUAGES: Partial<Record<string, true>> = {
  ar: true,
  he: true,
  fa: true,
  ur: true,
  ps: true,
  sd: true,
  yi: true,
  dv: true,
  ckb: true,
  ug: true,
};

/** "rtl" when `locale` is written right to left, else undefined (the page's direction). */
export function textDirection(locale: string): "rtl" | undefined {
  return RTL_LANGUAGES[locale.split("-")[0]?.toLowerCase() ?? ""] ? "rtl" : undefined;
}

/** Field types AI translation writes; rich text keeps its structure. */
const TRANSLATED_TYPES: Partial<Record<FieldDef["type"], true>> = {
  string: true,
  text: true,
  markdown: true,
  richText: true,
};

/**
 * Whether AI translation can write `field`: a localized, single text value, or blocks with text
 * to translate: any inside a localized component field (each locale has its own blocks), the
 * localized inner fields' inside a shared one (docs/LOCALIZATION.md), at any depth.
 */
export function isTranslatable(field: FieldDef, snapshot: SchemaSnapshot): boolean {
  if (field.type !== "component") {
    return field.localized && !field.list && TRANSLATED_TYPES[field.type] === true;
  }
  const seen = new Set<string>();
  const holdsText = (blocks: FieldDef, localizedOnly: boolean): boolean =>
    (blocks.config?.allowedComponentIds ?? []).some((id) => {
      if (seen.has(id)) return false;
      seen.add(id);
      const component = snapshot.models.find((model) => model.id === id);
      return (component?.fields ?? []).some((inner) =>
        inner.type === "component"
          ? holdsText(inner, localizedOnly && !inner.localized)
          : !inner.list &&
            TRANSLATED_TYPES[inner.type] === true &&
            (!localizedOnly || inner.localized),
      );
    });
  return holdsText(field, !field.localized);
}

/** A rich text document's text, one string per paragraph, heading or list item. */
export function richTextBlocks(value: unknown): string[] {
  const blocks: string[] = [];
  const visit = (node: unknown) => {
    if (typeof node !== "object" || node === null || !("content" in node)) return;
    if (!Array.isArray(node.content)) return;
    const children: unknown[] = node.content;
    const texts = children.flatMap((child) =>
      typeof child === "object" &&
      child !== null &&
      "text" in child &&
      typeof child.text === "string"
        ? [child.text]
        : [],
    );
    if (texts.length > 0) blocks.push(texts.join(""));
    else children.forEach(visit);
  };
  visit(value);
  return blocks;
}
