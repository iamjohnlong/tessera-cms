import type { SchemaOp, SchemaSnapshot } from "@tessera/core";

/** Where the CLI talks to: the deployment's HTTP actions URL and an API token. */
export interface Remote {
  url: string;
  token: string;
}

export interface RemoteSchema {
  project: string | null;
  environment: string;
  schemaVersion: number;
  snapshot: SchemaSnapshot;
}

/** An error the management API answered with: its code, message and details. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
  }
}

/** Calls the management API as the token; answers that aren't 2xx throw an ApiError. */
export async function call<T>(remote: Remote, path: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(new URL(path, remote.url), {
    ...init,
    headers: {
      Authorization: `Bearer ${remote.token}`,
      "Content-Type": "application/json",
      ...init.headers,
    },
  });
  const text = await response.text();
  let body: unknown;
  try {
    body = JSON.parse(text);
  } catch {
    body = undefined;
  }
  if (!response.ok) {
    const error =
      typeof body === "object" && body !== null && "error" in body ? body.error : undefined;
    if (typeof error === "object" && error !== null && "code" in error && "message" in error) {
      throw new ApiError(
        response.status,
        String(error.code),
        String(error.message),
        "details" in error ? error.details : undefined,
      );
    }
    throw new ApiError(response.status, "HTTP_ERROR", `${response.status} ${text.slice(0, 200)}`);
  }
  return body as T;
}

export const fetchSchema = (remote: Remote) => call<RemoteSchema>(remote, "/management/v1/schema");

export const applyPlan = (
  remote: Remote,
  plan: { baseSchemaVersion: number; ops: SchemaOp[]; title: string; confirmDestructive: boolean },
) =>
  call<{ changesetId: string; schemaVersion: number }>(remote, "/management/v1/schema/apply", {
    method: "POST",
    body: JSON.stringify(plan),
  });
