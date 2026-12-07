declare module "virtual:tessera-docs" {
  export const pages: import("../docsPlugin").DocPage[];
  /** A page's rendered HTML, or undefined for an unknown slug. */
  export function loadPage(slug: string): Promise<string> | undefined;
  export function loadSections(): Promise<import("../docsPlugin").DocSection[]>;
}
