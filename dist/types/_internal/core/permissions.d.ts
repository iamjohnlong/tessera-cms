/** Project permissions: what a role (or an API token, for `content:*`) lets its holder do. */
export declare const PERMISSIONS: readonly ["project:admin", "members:manage", "settings:read", "settings:write", "audit:read", "schema:write", "environments:manage", "content:read", "content:create", "content:update", "content:delete", "content:publish"];
export type Permission = (typeof PERMISSIONS)[number];
/** What each permission allows, in the words the Studio shows. */
export declare const PERMISSION_INFO: Record<Permission, {
    label: string;
    description: string;
}>;
/** The roles every project starts with, by key; they can't be changed or deleted. */
export declare const SYSTEM_ROLES: Record<string, {
    name: string;
    permissions: readonly Permission[];
}>;
/** The key of the system role a project can never be left without. */
export declare const OWNER_ROLE = "owner";
