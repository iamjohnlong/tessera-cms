import {
  type ApiData,
  isComponentValue,
  type ModelDef,
  type SchemaSnapshot,
} from "@tessera-cms/core";
import { fail } from "./errors";

/**
 * Everything that blocks a publish, reported at once (PUB-08): each published locale's
 * validation, reference rules and banned terms, and the unique values taken in the target stage.
 * lib/entryWrites.ts `publishEntry` collects them here and fails with one VALIDATION_FAILED.
 */

/**
 * One problem. `locale` is set when it's about a value of that locale (a localized field, or a
 * localized field inside a shared block); problems with shared values are listed once, without.
 */
export interface PublishIssue {
  path: string;
  code: string;
  message: string;
  locale?: string;
}

const SEGMENT = /^([A-Za-z][A-Za-z0-9_]*)(?:\[(\d+)\])?$/;

/**
 * Whether the value at an issue path (`title`, `blocks[2].heading`, `tags[0]`) in `data` (one
 * locale's merged draft, by apiId) belongs to the locale: a localized field, or one inside a
 * localized component field or a shared block's item.
 */
function isLocalizedPath(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  data: ApiData,
  path: string,
): boolean {
  let fields = model.fields;
  let values: Record<string, unknown> = data;
  for (const segment of path.split(".")) {
    const match = SEGMENT.exec(segment);
    const field = match && fields.find((candidate) => candidate.apiId === match[1]);
    if (!match || !field) return false;
    if (field.localized) return true;
    if (field.type !== "component") return false;
    const value = values[field.apiId];
    const item =
      match[2] === undefined ? value : Array.isArray(value) ? value[Number(match[2])] : null;
    if (!isComponentValue(item)) return false;
    const component = snapshot.models.find((candidate) => candidate.apiId === item.component);
    if (!component) return false;
    fields = component.fields;
    values = item.data;
  }
  return false;
}

export class PublishIssues {
  readonly #issues: PublishIssue[] = [];
  readonly #seen = new Set<string>();
  /** The first locale whose check found a problem, kept as `details.locale`. */
  #firstLocale: string | undefined;

  /**
   * Adds problems found in `at.data`, one locale's merged draft (each tagged with the locale when
   * its path is localized), or in shared values when `at` is omitted.
   */
  add(
    found: readonly { path: string; code: string; message: string }[],
    at?: { locale: string; model: ModelDef; snapshot: SchemaSnapshot; data: ApiData },
  ): void {
    if (found.length > 0 && at) this.#firstLocale ??= at.locale;
    for (const { path, code, message } of found) {
      const locale =
        at && isLocalizedPath(at.model, at.snapshot, at.data, path) ? at.locale : undefined;
      const key = JSON.stringify([locale ?? null, path, code, message]);
      if (this.#seen.has(key)) continue;
      this.#seen.add(key);
      this.#issues.push(locale ? { path, code, message, locale } : { path, code, message });
    }
  }

  /** Fails with VALIDATION_FAILED listing every problem in `details.errors`, if there are any. */
  failIfAny(): void {
    const [first] = this.#issues;
    if (!first) return;
    const more = this.#issues.length - 1;
    fail("VALIDATION_FAILED", more > 0 ? `${first.message} (and ${more} more)` : first.message, {
      ...(this.#firstLocale ? { locale: this.#firstLocale } : {}),
      errors: this.#issues.map((issue) => ({ ...issue })),
    });
  }
}
