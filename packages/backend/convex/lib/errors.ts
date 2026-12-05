import { ConvexError, type Value } from "convex/values";

export type ErrorCode =
  | "UNAUTHENTICATED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "CONFLICT"
  | "INVALID_SCHEMA"
  | "STALE_CHANGESET"
  | "CONFIRMATION_REQUIRED"
  | "VALIDATION_FAILED"
  | "UNIQUE_VIOLATION"
  | "SINGLETON_EXISTS"
  | "LOCALE_IN_USE"
  | "DOCUMENT_TOO_LARGE";

export interface ErrorData {
  code: ErrorCode;
  message: string;
  details?: Value;
}

/** Throws the structured error every public function uses; clients switch on `data.code`. */
export function fail(code: ErrorCode, message: string, details?: Value): never {
  const data: ErrorData = details === undefined ? { code, message } : { code, message, details };
  throw new ConvexError(data as unknown as Value);
}
