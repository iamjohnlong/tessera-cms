/**
 * The package's one set of type guards. The SDK has no dependencies, so manifests and messages
 * are checked by hand at the boundary (manifest.ts, protocol.ts) with these.
 */

export type Fields = Record<string, unknown>;

export const isRecord = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Non-blank text of at most `max` characters. */
export const isText = (value: unknown, max: number): value is string =>
  typeof value === "string" && value.trim().length > 0 && value.length <= max;

export const isMember = <T extends string>(list: readonly T[], value: unknown): value is T =>
  list.some((item) => item === value);

export const matches = (value: unknown, pattern: RegExp): value is string =>
  typeof value === "string" && pattern.test(value);
