import type { JSX } from "@solidjs/web";
import { HostError, type HostHandlers } from "@tessera-cms/app-sdk/host";
import type { AppContext, JsonObject, JsonValue } from "@tessera-cms/app-sdk/protocol";
import type { FieldDef, ModelDef } from "@tessera-cms/core";
import { Card, Icon } from "@tessera-cms/ui";
import { MenuItem, MenuItemIcon, MenuSeparator } from "@ui-sdk/solid/menu";
import { createContext, createMemo, For, Show, useContext } from "solid-js";
import { FieldFooter, FieldHeading, FieldName } from "~/components/entries/FieldInput";
import { toData } from "~/components/entries/formValues";
import { t } from "~/i18n";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { AppFrame } from "./AppFrame";
import {
  type AppAt,
  apiValueOf,
  appsAt,
  fieldApp,
  formValueOf,
  toJson,
  useEnvironmentApps,
} from "./apps";
import { openAppDialog } from "./overlays";

/**
 * Apps around the entry editor (docs/APPS.md): field locations in place of a field's widget,
 * sidebar panels, and entry actions in the ⋯ menu. The editor creates one bridge; apps read
 * the entry's data through it and set fields as if typed, so autosave writes the draft with the
 * person's own permissions (and only when the app's scopes allow it too).
 */
export interface EntryAppsBridge {
  model: () => ModelDef;
  entryId: () => string | null;
  locale: () => string;
  /** The form's data as the API has it (apiId → value); the last valid one while a value isn't. */
  data: () => JsonObject;
  /** Sets a top-level field from an API value; throws when it can't be edited. */
  setField: (apiId: string, value: JsonValue) => void;
  /** Whether a field (by its top-level apiId) can't be edited now. */
  locked: (apiId: string) => boolean;
}

/** Absent (null) outside an entry editor's fields, e.g. in a variant's form. */
export const EntryAppsContext = createContext<EntryAppsBridge | null>(null);

export function createEntryApps(options: {
  model: () => ModelDef;
  entryId: () => string | null;
  locale: () => string;
  values: () => Record<string, unknown>;
  setValue: (apiId: string, value: unknown) => void;
  locked: (apiId: string) => boolean;
}): EntryAppsBridge {
  const workspace = useWorkspace();
  const data = createMemo<JsonObject>((previous) => {
    const result = toData(options.model(), workspace().snapshot, options.values());
    return "data" in result ? (toJson(result.data) as JsonObject) : (previous ?? {});
  });
  return {
    model: options.model,
    entryId: options.entryId,
    locale: options.locale,
    data,
    locked: options.locked,
    setField: (apiId, value) => {
      const field = options.model().fields.find((candidate) => candidate.apiId === apiId);
      if (!field)
        throw new HostError(
          "NOT_FOUND",
          t("entryApps.hasNoField", { apiId: options.model().apiId, apiId2: apiId }),
        );
      if (field.type === "remote" || options.locked(apiId)) {
        throw new HostError(
          "FORBIDDEN",
          t("entryApps.cantBeEditedNow", { displayName: field.displayName }),
        );
      }
      options.setValue(apiId, formValueOf(field, workspace().snapshot, value));
    },
  };
}

/** The open entry, as apps get it in their context. */
const entryContext = (bridge: EntryAppsBridge): Pick<AppContext, "entry"> => ({
  entry: { id: bridge.entryId(), modelApiId: bridge.model().apiId, data: bridge.data() },
});

/** What apps around the editor can do with the entry. */
const entryHandlers = (bridge: EntryAppsBridge): HostHandlers => ({
  "entry.getData": () => ({ data: bridge.data() }),
  "entry.setField": ({ field, value }) => {
    bridge.setField(field, value);
    return null;
  },
});

/** The app editing `field`, when one is assigned and the field is in an entry editor. */
export function useFieldApp(field: () => FieldDef): () => AppAt | undefined {
  const bridge = useContext(EntryAppsContext);
  if (!bridge) return () => undefined;
  const apps = useEnvironmentApps();
  return () => fieldApp(apps(), field());
}

/**
 * A field edited by an app: its label row, the app's frame in place of the widget, and its
 * description and error. The app gets the API value and sets one back; the form converts.
 */
export function AppFieldInput(props: {
  at: AppAt;
  field: FieldDef;
  path: string;
  value: unknown;
  onValueChange: (value: unknown) => void;
  errors: FormErrors;
  locale: string;
  addon?: JSX.Element;
  inherited?: boolean | undefined;
}) {
  const workspace = useWorkspace();
  const bridge = useContext(EntryAppsContext);
  const apiValue = () => apiValueOf(props.field, workspace().snapshot, props.value);
  const error = () => props.errors[props.path];
  const errors = () => {
    const message = error();
    return message ? [message] : [];
  };
  const disabled = () => bridge?.locked(props.path.split(/[.[]/)[0] ?? props.path) ?? true;
  return (
    <div class="flex min-w-0 flex-col gap-1.5">
      <FieldHeading
        field={props.field}
        locale={props.locale}
        inherited={props.inherited}
        addon={props.addon}
        label={
          <span class="flex min-w-0 items-center gap-1.5 text-[0.8125rem] font-medium">
            <FieldName field={props.field} />
            <span
              class="inline-flex items-center gap-1 rounded px-1 text-[11px] font-normal text-muted ring-1 ring-line ring-inset"
              title={t("entryApps.editedWith", { name: props.at.app.manifest.name })}
            >
              <Icon name="appWindow" class="size-3" />
              {props.at.app.manifest.name}
            </span>
          </span>
        }
      />
      <AppFrame
        app={props.at.app}
        location={props.at.location}
        title={`${props.field.displayName} (${props.at.app.manifest.name})`}
        locale={props.locale}
        class={`rounded-lg ${error() ? "ring-1 ring-red-500/60" : ""}`}
        context={() => ({
          field: {
            apiId: props.field.apiId,
            displayName: props.field.displayName,
            type: props.field.type,
            list: props.field.list,
            required: props.field.required,
            localized: props.field.localized,
            value: apiValue() ?? null,
            errors: errors(),
            disabled: disabled(),
          },
          ...(bridge ? entryContext(bridge) : {}),
        })}
        handlers={{
          ...(bridge ? entryHandlers(bridge) : {}),
          "field.setValue": ({ value }) => {
            if (disabled()) {
              throw new HostError(
                "FORBIDDEN",
                t("entryApps.cantBeEditedNow", { displayName: props.field.displayName }),
              );
            }
            props.onValueChange(formValueOf(props.field, workspace().snapshot, value));
            return null;
          },
        }}
        watch={{
          fieldValue: apiValue,
          fieldErrors: errors,
          fieldDisabled: disabled,
          ...(bridge ? { entryData: bridge.data } : {}),
        }}
      />
      <FieldFooter id={props.path} description={props.field.description} error={error()} />
    </div>
  );
}

/** Sidebar panels of the apps that have one, for this entry's model. */
export function EntryAppPanels(props: { model: ModelDef }) {
  const bridge = useContext(EntryAppsContext);
  const apps = useEnvironmentApps();
  const panels = () => appsAt(apps(), "sidebar", props.model.apiId);
  return (
    <Show when={bridge}>
      {(current) => (
        <For each={panels()} keyed={(panel) => panel.app._id}>
          {(panel) => (
            <Card title={panel().location.title ?? panel().app.manifest.name} flush>
              <AppFrame
                app={panel().app}
                location={panel().location}
                title={panel().location.title ?? panel().app.manifest.name}
                locale={current().locale()}
                class="px-1 py-1"
                context={() => entryContext(current())}
                handlers={entryHandlers(current())}
                watch={{ entryData: current().data }}
              />
            </Card>
          )}
        </For>
      )}
    </Show>
  );
}

/** The ⋯ menu's items for apps with an entry action; each opens the app in a dialog. */
export function EntryAppMenuItems(props: { bridge: EntryAppsBridge }) {
  const apps = useEnvironmentApps();
  const actions = () => appsAt(apps(), "entryAction", props.bridge.model().apiId);
  return (
    <Show when={actions().length > 0}>
      <MenuSeparator />
      <For each={actions()}>
        {(action) => (
          <MenuItem
            onSelect={() =>
              void openAppDialog({
                app: action.app,
                location: action.location,
                path: action.location.path,
                title: action.location.title ?? action.app.manifest.name,
                locale: props.bridge.locale(),
                size: "medium",
                params: null,
                context: entryContext(props.bridge),
                handlers: entryHandlers(props.bridge),
              })
            }
          >
            <MenuItemIcon>
              <Icon name="appWindow" />
            </MenuItemIcon>
            {action.location.title ?? action.app.manifest.name}…
          </MenuItem>
        )}
      </For>
    </Show>
  );
}
