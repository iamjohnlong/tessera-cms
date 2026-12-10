import type { AssetRules } from "./schemaTypes";

/**
 * Asset rules (FS-03/FT-16): a file size range and image dimension limits on an asset field.
 * The API refuses an asset that breaks them on every write (create, update, publish), like the
 * field's file types; the Studio's picker shows such assets disabled, with the reason.
 */

/** An aspect ratio within this fraction of the rule's counts as matching it. */
const ASPECT_TOLERANCE = 0.01;

const RATIO = /^(\d+(?:\.\d+)?):(\d+(?:\.\d+)?)$/;

/** `16:9` as 16/9; null when it isn't `width:height` with positive numbers. */
export function parseAspectRatio(text: string): number | null {
  const match = RATIO.exec(text.trim());
  const width = Number(match?.[1]);
  const height = Number(match?.[2]);
  return match && width > 0 && height > 0 ? width / height : null;
}

/** `1.5 MB`, `120 KB`, `512 bytes`. */
export function formatBytes(bytes: number): string {
  if (bytes >= 1_000_000) return `${Math.round(bytes / 100_000) / 10} MB`;
  if (bytes >= 1_000) return `${Math.round(bytes / 100) / 10} KB`;
  return `${bytes} bytes`;
}

/** What's wrong with a field's rules themselves (the schema's invariants). */
export function assetRulesProblems(rules: AssetRules): string[] {
  const problems: string[] = [];
  const counts = [
    ["minBytes", rules.minBytes],
    ["maxBytes", rules.maxBytes],
    ["minWidth", rules.minWidth],
    ["maxWidth", rules.maxWidth],
    ["minHeight", rules.minHeight],
    ["maxHeight", rules.maxHeight],
  ] as const;
  for (const [name, value] of counts) {
    if (value !== undefined && (!Number.isInteger(value) || value < 0)) {
      problems.push(`The asset rule ${name} must be a whole number of at least 0`);
    }
  }
  const ranges = [
    ["file size", rules.minBytes, rules.maxBytes],
    ["width", rules.minWidth, rules.maxWidth],
    ["height", rules.minHeight, rules.maxHeight],
  ] as const;
  for (const [name, min, max] of ranges) {
    if (min !== undefined && max !== undefined && min > max) {
      problems.push(`The minimum ${name} is larger than the maximum`);
    }
  }
  if (rules.aspectRatio !== undefined && parseAspectRatio(rules.aspectRatio) === null) {
    problems.push(`"${rules.aspectRatio}" isn't an aspect ratio like 16:9`);
  }
  return problems;
}

/** The asset facts the rules look at. */
export interface AssetFacts {
  size: number;
  width?: number | undefined;
  height?: number | undefined;
}

/** Why `asset` breaks `rules`, or undefined when it doesn't (no rules: nothing does). */
export function assetRuleProblem(
  rules: AssetRules | undefined,
  asset: AssetFacts,
): string | undefined {
  if (!rules) return undefined;
  if (rules.minBytes !== undefined && asset.size < rules.minBytes) {
    return `is ${formatBytes(asset.size)}; the minimum is ${formatBytes(rules.minBytes)}`;
  }
  if (rules.maxBytes !== undefined && asset.size > rules.maxBytes) {
    return `is ${formatBytes(asset.size)}; the maximum is ${formatBytes(rules.maxBytes)}`;
  }
  const dimensions =
    rules.minWidth !== undefined ||
    rules.maxWidth !== undefined ||
    rules.minHeight !== undefined ||
    rules.maxHeight !== undefined ||
    rules.aspectRatio !== undefined;
  if (!dimensions) return undefined;
  const { width, height } = asset;
  if (width === undefined || height === undefined) {
    return "has no dimensions; the field takes images of a given size";
  }
  const size = `is ${width}×${height}`;
  if (rules.minWidth !== undefined && width < rules.minWidth) {
    return `${size}; it must be at least ${rules.minWidth} pixels wide`;
  }
  if (rules.maxWidth !== undefined && width > rules.maxWidth) {
    return `${size}; it must be at most ${rules.maxWidth} pixels wide`;
  }
  if (rules.minHeight !== undefined && height < rules.minHeight) {
    return `${size}; it must be at least ${rules.minHeight} pixels high`;
  }
  if (rules.maxHeight !== undefined && height > rules.maxHeight) {
    return `${size}; it must be at most ${rules.maxHeight} pixels high`;
  }
  const ratio = rules.aspectRatio === undefined ? null : parseAspectRatio(rules.aspectRatio);
  if (ratio !== null && height > 0 && Math.abs(width / height / ratio - 1) > ASPECT_TOLERANCE) {
    return `${size}; its aspect ratio must be ${rules.aspectRatio}`;
  }
  return undefined;
}

/** The rules in words, for the field's help in the Studio: `≤ 2 MB · at least 1200×630 · 16:9`. */
export function describeAssetRules(rules: AssetRules | undefined): string | undefined {
  if (!rules) return undefined;
  const parts: string[] = [];
  if (rules.minBytes !== undefined) parts.push(`at least ${formatBytes(rules.minBytes)}`);
  if (rules.maxBytes !== undefined) parts.push(`up to ${formatBytes(rules.maxBytes)}`);
  const range = (min: number | undefined, max: number | undefined, what: string) => {
    if (min !== undefined && max !== undefined) parts.push(`${min}–${max} px ${what}`);
    else if (min !== undefined) parts.push(`at least ${min} px ${what}`);
    else if (max !== undefined) parts.push(`at most ${max} px ${what}`);
  };
  range(rules.minWidth, rules.maxWidth, "wide");
  range(rules.minHeight, rules.maxHeight, "high");
  if (rules.aspectRatio !== undefined) parts.push(`aspect ratio ${rules.aspectRatio}`);
  return parts.length > 0 ? parts.join(" · ") : undefined;
}
