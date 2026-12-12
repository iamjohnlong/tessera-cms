import type { AssetRules } from "./schemaTypes.js";
/** `16:9` as 16/9; null when it isn't `width:height` with positive numbers. */
export declare function parseAspectRatio(text: string): number | null;
/** `1.5 MB`, `120 KB`, `512 bytes`. */
export declare function formatBytes(bytes: number): string;
/** What's wrong with a field's rules themselves (the schema's invariants). */
export declare function assetRulesProblems(rules: AssetRules): string[];
/** The asset facts the rules look at. */
export interface AssetFacts {
    size: number;
    width?: number | undefined;
    height?: number | undefined;
}
/** Why `asset` breaks `rules`, or undefined when it doesn't (no rules: nothing does). */
export declare function assetRuleProblem(rules: AssetRules | undefined, asset: AssetFacts): string | undefined;
/** The rules in words, for the field's help in the Studio: `≤ 2 MB · at least 1200×630 · 16:9`. */
export declare function describeAssetRules(rules: AssetRules | undefined): string | undefined;
