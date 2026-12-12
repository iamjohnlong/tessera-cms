/**
 * The package's one set of type guards. The SDK has no dependencies, so manifests and messages
 * are checked by hand at the boundary (manifest.ts, protocol.ts) with these.
 */
export type Fields = Record<string, unknown>;
export declare const isRecord: (value: unknown) => value is Fields;
/** Non-blank text of at most `max` characters. */
export declare const isText: (value: unknown, max: number) => value is string;
export declare const isMember: <T extends string>(list: readonly T[], value: unknown) => value is T;
export declare const matches: (value: unknown, pattern: RegExp) => value is string;
