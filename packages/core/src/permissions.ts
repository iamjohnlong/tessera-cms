/** Project permissions: what a role (or an API token, for `content:*`) lets its holder do. */
export const PERMISSIONS = [
  "project:admin",
  "members:manage",
  "settings:read",
  "settings:write",
  "audit:read",
  "schema:write",
  "environments:manage",
  "content:read",
  "content:create",
  "content:update",
  "content:delete",
  "content:publish",
] as const;

export type Permission = (typeof PERMISSIONS)[number];

/** What each permission allows, in the words the Studio shows. */
export const PERMISSION_INFO: Record<Permission, { label: string; description: string }> = {
  "project:admin": {
    label: "Administer the project",
    description: "Delete the project and do everything else.",
  },
  "members:manage": {
    label: "Manage members",
    description: "Invite people, change their roles, remove them, and edit custom roles.",
  },
  "settings:read": {
    label: "See settings",
    description: "Locales, previews, roles, API tokens, webhooks and public API access, read-only.",
  },
  "settings:write": {
    label: "Change settings",
    description: "Locales, preview URLs, API tokens, webhooks and public API access.",
  },
  "audit:read": {
    label: "Read the audit log",
    description: "Who changed what in the project, and export it.",
  },
  "schema:write": {
    label: "Change the schema",
    description: "Models, components, fields and enumerations.",
  },
  "environments:manage": {
    label: "Manage all environments",
    description: "Clone any environment and point any alias, not just the token's own environment.",
  },
  "content:read": { label: "Read content", description: "Entries, assets and the playground." },
  "content:create": { label: "Create entries", description: "And upload assets." },
  "content:update": { label: "Change drafts", description: "Edit entries and assets." },
  "content:delete": { label: "Delete entries", description: "And delete assets." },
  "content:publish": { label: "Publish", description: "Publish and unpublish entries." },
};

const CONTENT_PERMISSIONS = PERMISSIONS.filter((permission) => permission.startsWith("content:"));

/** The roles every project starts with, by key; they can't be changed or deleted. */
export const SYSTEM_ROLES: Record<string, { name: string; permissions: readonly Permission[] }> = {
  owner: { name: "Owner", permissions: PERMISSIONS },
  admin: { name: "Admin", permissions: PERMISSIONS },
  developer: {
    name: "Developer",
    permissions: PERMISSIONS.filter((p) => p !== "project:admin" && p !== "members:manage"),
  },
  editor: { name: "Editor", permissions: [...CONTENT_PERMISSIONS, "settings:read"] },
  contributor: {
    name: "Contributor",
    permissions: ["content:read", "content:create", "content:update", "settings:read"],
  },
  viewer: { name: "Viewer", permissions: ["content:read"] },
};

/** The key of the system role a project can never be left without. */
export const OWNER_ROLE = "owner";
