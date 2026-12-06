/** Project permissions: what a role (or an API token, for `content:*`) lets its holder do. */
export const PERMISSIONS = [
  "project:admin",
  "members:manage",
  "settings:write",
  "schema:write",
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
  "settings:write": {
    label: "Change settings",
    description: "Locales, preview URLs, API tokens and webhooks.",
  },
  "schema:write": {
    label: "Change the schema",
    description: "Models, components, fields and enumerations.",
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
  editor: { name: "Editor", permissions: CONTENT_PERMISSIONS },
  contributor: {
    name: "Contributor",
    permissions: ["content:read", "content:create", "content:update"],
  },
  viewer: { name: "Viewer", permissions: ["content:read"] },
};

/** The key of the system role a project can never be left without. */
export const OWNER_ROLE = "owner";
