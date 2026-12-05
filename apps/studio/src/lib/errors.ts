import { ConvexError } from "convex/values";
import type { FormErrors } from "./form";

/** The structured error every Tessera function throws (`lib/errors.ts` in the backend). */
export interface AppError {
  code: string;
  message: string;
  details?: unknown;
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
      message: data.message,
      details: "details" in data ? data.details : undefined,
    };
  }
  return { code: "UNKNOWN", message: error instanceof Error ? error.message : String(error) };
}

/**
 * Field messages from an error: VALIDATION_FAILED and INVALID_SCHEMA list issues by path,
 * UNIQUE_VIOLATION names one field.
 */
export function fieldErrorsOf(error: AppError): FormErrors {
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
    if ("path" in issue && typeof issue.path === "string" && "message" in issue) {
      errors[issue.path] ??= String(issue.message);
    }
  }
  return errors;
}
