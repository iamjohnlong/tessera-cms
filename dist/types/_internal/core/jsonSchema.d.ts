import type { EntryIssue } from "./entryData.js";
/** What's wrong with a field's JSON Schema text, if anything. */
export declare function jsonSchemaProblem(text: string): string | undefined;
/**
 * Where `value` breaks the schema: one issue per failing place (the most specific errors, not
 * the "something below failed" ones above them), with entry paths under `path`. A schema that
 * can't be used gives one issue on `path`.
 */
export declare function jsonSchemaIssues(schemaText: string, value: unknown, path: string, name: string): EntryIssue[];
