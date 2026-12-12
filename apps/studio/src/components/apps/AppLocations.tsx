import { Link } from "@tanstack/solid-router";
import type { JsonObject } from "@tessera-cms/app-sdk/protocol";
import type { ModelDef } from "@tessera-cms/core";
import { Button, Card, Icon, SidebarGroup, SidebarItem } from "@tessera-cms/ui";
import { For, Show } from "solid-js";
import { FieldCell, type Row } from "~/components/table/cells";
import { t } from "~/i18n";
import type { Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { AppFrame } from "./AppFrame";
import { appsAt, fieldApp, toJson, useEnvironmentApps } from "./apps";
import { openAppDialog } from "./overlays";

/**
 * App locations outside the entry editor (docs/APPS.md): table cells, bulk actions, dashboard
 * widgets and the navigation of app pages.
 */

/** A content list cell: an app's table-cell location when the field has one, else the usual. */
export function AppFieldCell(props: {
  model: ModelDef;
  field: ModelDef["fields"][number];
  row: Row;
  locale: string;
  editable: boolean;
}) {
  const apps = useEnvironmentApps();
  const cell = () => fieldApp(apps(), props.field, "fieldCell");
  return (
    <Show when={cell()} fallback={<FieldCell {...props} />}>
      {(at) => (
        <AppFrame
          app={at().app}
          location={at().location}
          title={`${props.field.displayName} (${at().app.manifest.name})`}
          locale={props.locale}
          class="-my-1 max-h-24 overflow-hidden"
          context={() => ({
            field: {
              apiId: props.field.apiId,
              displayName: props.field.displayName,
              type: props.field.type,
              list: props.field.list,
              required: props.field.required,
              localized: props.field.localized,
              value: toJson(props.row.data[props.field.apiId]),
              errors: [],
              disabled: true,
            },
            entry: {
              id: props.row.id,
              modelApiId: props.model.apiId,
              data: toJson(props.row.data) as JsonObject,
            },
          })}
          watch={{ fieldValue: () => toJson(props.row.data[props.field.apiId]) }}
        />
      )}
    </Show>
  );
}

/** Bulk actions of apps, for the selection bar: each opens the app with the selected entries. */
export function BulkAppActions(props: {
  model: ModelDef;
  locale: string;
  selectedIds: Id<"entries">[];
  disabled: boolean;
}) {
  const apps = useEnvironmentApps();
  return (
    <For each={appsAt(apps(), "bulkAction", props.model.apiId)}>
      {(action) => (
        <Button
          variant="ghost"
          size="sm"
          disabled={props.disabled}
          onClick={() =>
            void openAppDialog({
              app: action.app,
              location: action.location,
              path: action.location.path,
              title: action.location.title ?? action.app.manifest.name,
              locale: props.locale,
              size: "medium",
              params: null,
              context: {
                selection: { modelApiId: props.model.apiId, entryIds: [...props.selectedIds] },
              },
              handlers: {},
            })
          }
        >
          <Icon name="appWindow" class="size-3.5" />
          {action.location.title ?? action.app.manifest.name}
        </Button>
      )}
    </For>
  );
}

/** Dashboard widgets of apps, as cards. */
export function DashboardApps() {
  const workspace = useWorkspace();
  const apps = useEnvironmentApps();
  return (
    <For each={appsAt(apps(), "dashboard")} keyed={(widget) => widget.app._id}>
      {(widget) => (
        <Card title={widget().location.title ?? widget().app.manifest.name} flush>
          <AppFrame
            app={widget().app}
            location={widget().location}
            title={widget().location.title ?? widget().app.manifest.name}
            locale={workspace().environment.defaultLocale}
            class="px-3.5 py-3"
          />
        </Card>
      )}
    </For>
  );
}

/** The navigation's Apps group: one item per app page; absent when no app has a page. */
export function AppsNavGroup() {
  const workspace = useWorkspace();
  const apps = useEnvironmentApps();
  const pages = () => appsAt(apps(), "page");
  return (
    <Show when={pages().length > 0}>
      <SidebarGroup label={t("common.apps")}>
        <For each={pages()}>
          {(page) => (
            <SidebarItem
              label={page.location.title ?? page.app.manifest.name}
              icon={<Icon name="appWindow" />}
              render={(attributes) => (
                <Link
                  {...attributes}
                  to="/projects/$slug/apps/$installationId"
                  params={{ slug: workspace().project.slug, installationId: page.app._id }}
                  search={{ env: workspace().environment.apiId }}
                />
              )}
            />
          )}
        </For>
      </SidebarGroup>
    </Show>
  );
}
