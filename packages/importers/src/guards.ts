/**
 * The one guard for other systems' JSON: exports, API responses and pasted samples are read
 * field by field, and every field is checked with `typeof` where it's used.
 */
export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** The array, or an empty one for anything else. */
export const arrayOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** The string, or undefined for anything else. */
export const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;
