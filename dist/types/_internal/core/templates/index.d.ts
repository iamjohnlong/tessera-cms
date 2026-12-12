import type { ProjectTemplate } from "./define.js";
export * from "./define.js";
export declare const BLANK_TEMPLATE: ProjectTemplate;
/** Starter templates in the order the Studio offers them; Blank first. */
export declare const PROJECT_TEMPLATES: readonly ProjectTemplate[];
export declare function getProjectTemplate(id: string): ProjectTemplate | undefined;
