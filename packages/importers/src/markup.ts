import { Parser } from "htmlparser2";

/** An element of parsed HTML or XML; text is a plain string. */
export interface MarkupElement {
  name: string;
  attrs: Record<string, string>;
  children: MarkupNode[];
}
export type MarkupNode = MarkupElement | string;

/**
 * Parses HTML (tag names lowercased, entities decoded, unclosed tags closed) or XML (names kept,
 * CDATA read as text) into a tree under a `#root` element.
 */
export function parseMarkup(source: string, options: { xml: boolean }): MarkupElement {
  const root: MarkupElement = { name: "#root", attrs: {}, children: [] };
  const stack: MarkupElement[] = [root];
  const parser = new Parser(
    {
      onopentag(name, attrs) {
        const element: MarkupElement = { name, attrs, children: [] };
        stack.at(-1)?.children.push(element);
        stack.push(element);
      },
      ontext(text) {
        const parent = stack.at(-1);
        if (!parent) return;
        const last = parent.children.at(-1);
        if (typeof last === "string") parent.children[parent.children.length - 1] = last + text;
        else parent.children.push(text);
      },
      onclosetag() {
        if (stack.length > 1) stack.pop();
      },
    },
    { xmlMode: options.xml, recognizeCDATA: true, decodeEntities: true },
  );
  parser.write(source);
  parser.end();
  return root;
}

/** The text of a node and everything in it. */
export function textOf(node: MarkupNode | undefined): string {
  if (node === undefined) return "";
  return typeof node === "string" ? node : node.children.map(textOf).join("");
}

/** Child elements named `name`. */
export const childrenNamed = (element: MarkupElement, name: string): MarkupElement[] =>
  element.children.filter(
    (child): child is MarkupElement => typeof child !== "string" && child.name === name,
  );
