import { BLOG_TEMPLATE } from "./blog";
import type { ProjectTemplate } from "./define";
import { DOCS_TEMPLATE } from "./docs";
import { ECOMMERCE_TEMPLATE } from "./ecommerce";
import { MARKETING_TEMPLATE } from "./marketing";
import { MULTI_BRAND_TEMPLATE } from "./multiBrand";

export * from "./define";

export const BLANK_TEMPLATE: ProjectTemplate = {
  id: "blank",
  name: "Blank",
  description: "An empty schema. Model your content from scratch.",
  enumerations: [],
  models: [],
  samples: [],
};

/** Starter templates in the order the Studio offers them; Blank first. */
export const PROJECT_TEMPLATES: readonly ProjectTemplate[] = [
  BLANK_TEMPLATE,
  BLOG_TEMPLATE,
  DOCS_TEMPLATE,
  MARKETING_TEMPLATE,
  ECOMMERCE_TEMPLATE,
  MULTI_BRAND_TEMPLATE,
];

export function getProjectTemplate(id: string): ProjectTemplate | undefined {
  return PROJECT_TEMPLATES.find((template) => template.id === id);
}
