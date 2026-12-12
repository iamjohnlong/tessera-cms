import { PERMISSION_INFO, type Permission } from "@tessera-cms/core";
import { tDynamic } from "~/i18n";

/** A permission's name in the Studio's language (`@tessera-cms/core` holds the English). */
export const permissionLabel = (permission: Permission) =>
  tDynamic("permission.label.", permission, PERMISSION_INFO[permission].label);

export const permissionDescription = (permission: Permission) =>
  tDynamic("permission.description.", permission, PERMISSION_INFO[permission].description);

/**
 * A role's name as shown: the six system roles are named in the Studio's language; a custom
 * role keeps the name its project gave it.
 */
export const roleText = (name: string) => tDynamic("role.name.", name, name);
