import { useQuery } from "@tanstack/solid-query";
import {
  APP_SCOPE_INFO,
  type AppLocation,
  type AppLocationType,
  type AppScope,
  findLocation,
} from "@tessera-cms/app-sdk/manifest";
import type { JsonValue } from "@tessera-cms/app-sdk/protocol";
import { convexQuery } from "@tessera-cms/convex-solid";
import type { FieldDef, ModelDef, SchemaSnapshot } from "@tessera-cms/core";
import type { FunctionReturnType } from "convex/server";
import { createSignal } from "solid-js";
import { toData, toFormValues } from "~/components/entries/formValues";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * Apps in the Studio (docs/APPS.md): the apps available in the open environment, where they show
 * up, and what each may do for the person using it.
 */

export type EnvironmentApps = FunctionReturnType<typeof api.apps.forEnvironment>;
export type InstalledApp = EnvironmentApps["installations"][number];

/** An installed app at one of its locations. */
export interface AppAt {
  app: InstalledApp;
  location: AppLocation;
}

const NO_APPS: EnvironmentApps = { installations: [], assignments: [] };

/**
 * The apps available in the open environment. Empty until loaded, so nothing waits on it: an
 * editor shows built-in widgets for the moment it takes.
 */
export function useEnvironmentApps(): () => EnvironmentApps {
  const workspace = useWorkspace();
  const query = useQuery(() =>
    convexQuery(api.apps.forEnvironment, { environmentId: workspace().environment._id }),
  );
  return () => (query.isSuccess ? query.data : NO_APPS);
}

/** Every installed app with a location of `type` (and for `modelApiId`, when it filters). */
export function appsAt(apps: EnvironmentApps, type: AppLocationType, modelApiId?: string): AppAt[] {
  return apps.installations.flatMap((app) => {
    const location = findLocation(app.manifest, type);
    if (!location) return [];
    if (modelApiId && location.models && !location.models.includes(modelApiId)) return [];
    return [{ app, location }];
  });
}

/** The app editing a field (its field location), or with `cell` its table-cell location. */
export function fieldApp(
  apps: EnvironmentApps,
  field: Pick<FieldDef, "id">,
  type: "field" | "fieldCell" = "field",
): AppAt | undefined {
  const assignment = apps.assignments.find((candidate) => candidate.fieldId === field.id);
  const app = assignment
    ? apps.installations.find((candidate) => candidate._id === assignment.installationId)
    : undefined;
  const location = app ? findLocation(app.manifest, type) : undefined;
  return app && location ? { app, location } : undefined;
}

/** What the app may do for this person: its scopes they hold too. */
export const effectiveScopes = (
  app: Pick<InstalledApp, "scopes">,
  permissions: readonly string[],
): AppScope[] =>
  app.scopes.filter((scope) => permissions.includes(APP_SCOPE_INFO[scope].permission));

/** A value as plain JSON for a frame: no proxies, no `undefined`. */
export const toJson = (value: unknown): JsonValue =>
  value === undefined ? null : (JSON.parse(JSON.stringify(value)) as JsonValue);

/** A model holding just `field`, to convert one field's value with the editor's helpers. */
const oneField = (field: FieldDef): ModelDef => ({
  id: "app",
  apiId: "App",
  pluralApiId: "Apps",
  displayName: t("apps.app"),
  kind: "component",
  fields: [field],
});

/** A field's form value as its API value (what apps see), or undefined while it's invalid. */
export function apiValueOf(field: FieldDef, snapshot: SchemaSnapshot, formValue: unknown) {
  const result = toData(oneField(field), snapshot, { [field.apiId]: formValue });
  return "data" in result ? toJson(result.data[field.apiId]) : undefined;
}

/** An API value (from an app) as the field's form value. */
export const formValueOf = (field: FieldDef, snapshot: SchemaSnapshot, value: unknown) =>
  toFormValues(oneField(field), snapshot, { [field.apiId]: value })[field.apiId];

/** The Studio's theme, live: the root element's `data-theme`, which the theme menu sets. */
const readTheme = () =>
  typeof document !== "undefined" && document.documentElement.dataset.theme === "dark"
    ? "dark"
    : "light";
const [studioTheme, setStudioTheme] = createSignal<"light" | "dark">(readTheme());
if (typeof document !== "undefined") {
  new MutationObserver(() => setStudioTheme(readTheme())).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
}

export { studioTheme };
