import type { ContentRule, FieldAccess, SchemaOp, SchemaSnapshot } from "@tessera/core";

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

/** Settings sections config as code manages, in the order changes are applied. */
export const SETTINGS_SECTIONS = [
  "stages",
  "locales",
  "roles",
  "webhooks",
  "workflows",
  "previewUrls",
] as const;
export type SettingsSection = (typeof SETTINGS_SECTIONS)[number];

export interface RemoteLocale {
  code: string;
  displayName: string;
  fallbacks: string[];
}
export interface RemoteStage {
  apiId: string;
  displayName: string;
  color: string;
  system: boolean;
}
export interface RemoteRole {
  key: string;
  name: string;
  permissions: string[];
  publishStages?: string[];
  contentRules?: ContentRule[];
  fieldAccess?: FieldAccess[];
}
export interface RemoteWebhook {
  id: string;
  name: string;
  url: string;
  enabled: boolean;
  events: string[];
  modelIds: string[];
  stages: string[];
  includePayload: boolean;
  /** SHA-256 (hex) of the signing secret; only for tokens that may change settings. */
  secretSha256?: string;
}
export interface RemoteWorkflowStep {
  id: string;
  apiId: string;
  name: string;
  color: string;
  roleKeys: string[];
  tokenIds: string[];
  editable: boolean;
  returnToStepId?: string;
  publishStages: string[];
}
export interface RemoteWorkflow {
  id: string;
  name: string;
  modelIds: string[];
  overrideRoleKeys: string[];
  steps: RemoteWorkflowStep[];
}
export interface RemotePreviewUrl {
  id: string;
  modelId: string;
  name: string;
  template: string;
}

/** The environment's settings (`GET /management/v1/settings`), with a hash per section. */
export interface RemoteSettings {
  project: string | null;
  environment: string;
  hashes: Record<SettingsSection, string>;
  settings: {
    locales: { defaultLocale: string; locales: RemoteLocale[] };
    stages: RemoteStage[];
    roles: RemoteRole[];
    webhooks: RemoteWebhook[];
    workflows: RemoteWorkflow[];
    previewUrls: RemotePreviewUrl[];
  };
  /** The project's system role keys (owner, editor…). */
  systemRoles: string[];
  /** The environment's API tokens, which workflow steps name. */
  tokens: { id: string; name: string }[];
}

type RoleFields = Omit<RemoteRole, "contentRules" | "fieldAccess"> & {
  contentRules: ContentRule[];
  fieldAccess: FieldAccess[];
};
type WebhookFields = Omit<RemoteWebhook, "id" | "secretSha256"> & { secret?: string };
type WorkflowFields = Omit<RemoteWorkflow, "id">;

/** One change `tessera apply` sends; the server runs them in order, all or nothing. */
export type SettingsChange =
  | { section: "locales"; action: "set"; defaultLocale: string; locales: RemoteLocale[] }
  | ({ section: "stages"; action: "create" | "update" } & Omit<RemoteStage, "system">)
  | { section: "stages"; action: "reorder"; apiIds: string[] }
  | { section: "stages"; action: "remove"; apiId: string }
  | ({ section: "roles"; action: "create" | "update" } & RoleFields)
  | { section: "roles"; action: "remove"; key: string }
  | ({ section: "webhooks"; action: "create" } & WebhookFields)
  | ({ section: "webhooks"; action: "update"; id: string } & WebhookFields)
  | { section: "webhooks"; action: "remove"; id: string }
  | ({ section: "workflows"; action: "create" } & WorkflowFields)
  | ({ section: "workflows"; action: "update"; id: string } & WorkflowFields)
  | { section: "workflows"; action: "remove"; id: string }
  | { section: "previewUrls"; action: "create"; modelId: string; name: string; template: string }
  | { section: "previewUrls"; action: "update"; id: string; name: string; template: string }
  | { section: "previewUrls"; action: "remove"; id: string };

export const fetchSettings = (remote: Remote) =>
  call<RemoteSettings>(remote, "/management/v1/settings");

export const applySettings = (
  remote: Remote,
  plan: {
    base: Partial<Record<SettingsSection, string>>;
    changes: SettingsChange[];
    confirm: boolean;
  },
) =>
  call<{ applied: number; hashes: Record<SettingsSection, string> }>(
    remote,
    "/management/v1/settings/apply",
    { method: "POST", body: JSON.stringify(plan) },
  );
