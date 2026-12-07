import type { FieldDef } from "@tessera/core";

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

/** Whether AI translation can write `field`: a localized, single text value. */
export const isTranslatable = (field: FieldDef): boolean =>
  field.localized && !field.list && TRANSLATED_TYPES[field.type] === true;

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
