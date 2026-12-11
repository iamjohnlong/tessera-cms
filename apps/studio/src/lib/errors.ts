import { ConvexError } from "convex/values";
import { currentLanguage, tDynamic } from "~/i18n";
import type { FormErrors } from "./form";

/** The structured error every Tessera function throws (`lib/errors.ts` in the backend). */
export interface AppError {
  code: string;
  message: string;
  details?: unknown;
}

/**
 * The backend writes its messages in English. In another language the Studio shows its own
 * message for the error's code (`error.*`, `issue.*`), and the server's where it has none.
 */
function localized(prefix: string, code: string, serverMessage: string): string {
  return currentLanguage() === "en" ? serverMessage : tDynamic(prefix, code, serverMessage);
}

export function toAppError(error: unknown): AppError {
  const data: unknown = error instanceof ConvexError ? error.data : undefined;
  if (
    typeof data === "object" &&
    data !== null &&
    "code" in data &&
    typeof data.code === "string" &&
    "message" in data &&
    typeof data.message === "string"
  ) {
    return {
      code: data.code,
      message: localized("error.", data.code, data.message),
      details: "details" in data ? data.details : undefined,
    };
  }
  return { code: "UNKNOWN", message: error instanceof Error ? error.message : String(error) };
}

/**
 * Field messages from an error: VALIDATION_FAILED and INVALID_SCHEMA list issues by path,
 * UNIQUE_VIOLATION names one field. Given `locale`, issues a publish found in another locale
 * (their `locale` differs) are left out: they belong to that locale's fields.
 */
export function fieldErrorsOf(error: AppError, locale?: string): FormErrors {
  const { details } = error;
  if (typeof details !== "object" || details === null) return {};
  if ("field" in details && typeof details.field === "string") {
    return { [details.field]: error.message };
  }
  const issues: unknown = "errors" in details ? details.errors : details;
  if (!Array.isArray(issues)) return {};
  const errors: FormErrors = {};
  for (const issue of issues) {
    if (typeof issue !== "object" || issue === null) continue;
    if (locale && "locale" in issue && issue.locale !== locale) continue;
    if ("path" in issue && typeof issue.path === "string" && "message" in issue) {
      const code = "code" in issue && typeof issue.code === "string" ? issue.code : "";
      errors[issue.path] ??= localized("issue.", code, String(issue.message));
    }
  }
  return errors;
}
