import { useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Card,
  FormDrawer,
  Icon,
  MultiSelectField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon, MenuSeparator } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace, type Workspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  Mono,
  REVEAL_ON_HOVER,
  RowMenu,
  SettingsSection,
} from "./parts";

type Locale = Workspace["environment"]["locales"][number];

/** Saves the environment's locales; resolves to an error message, or null on success. */
type SaveLocales = (
  locales: Locale[],
  defaultLocale: string,
  success: string,
) => Promise<string | null>;

/** The environment's locales: add, edit, remove, and pick the default. */
export function LocalesSection() {
  const workspace = useWorkspace();
  const updateLocales = useConvexMutation(api.environments.updateLocales);
  const confirm = createConfirm<Confirmation>();
  const environment = () => workspace().environment;
  const canEdit = () => workspace().permissions.includes("settings:write");
  const nameOf = (code: string) =>
    environment().locales.find((locale) => locale.code === code)?.displayName ?? code;

  const save: SaveLocales = async (locales, defaultLocale, success) => {
    try {
      await updateLocales({
        environmentId: environment()._id,
        defaultLocale,
        locales: locales.map(({ code, displayName, fallbacks }) => ({
          code,
          displayName,
          fallbacks,
        })),
      });
      toast(success);
      return null;
    } catch (error) {
      const { message } = toAppError(error);
      toast("Couldn't update the locales", { description: message });
      return message;
    }
  };

  const remove = async (code: string) => {
    const confirmed = await confirm({
      title: `Remove ${code}?`,
      description:
        "A locale that still has content can't be removed; delete or unpublish its content first.",
      action: "Remove locale",
    });
    if (!confirmed) return;
    const locales = environment()
      .locales.filter((locale) => locale.code !== code)
      .map((locale) => ({ ...locale, fallbacks: locale.fallbacks.filter((f) => f !== code) }));
    await save(locales, environment().defaultLocale, `Removed ${code}`);
  };

  return (
    <SettingsSection
      id="locales"
      title="Locales"
      description="Localized fields hold a value per locale. A missing value falls back through the locale's fallbacks, in order."
      actions={
        <Show when={canEdit()}>
          <LocaleDrawer save={save} />
        </Show>
      }
    >
      <Card flush>
        <div class="overflow-x-auto">
          <table class={tableClasses.table} aria-label="Locales">
            <thead class={tableClasses.head}>
              <tr>
                <th class={tableClasses.headCell}>Locale</th>
                <th class={tableClasses.headCell}>Code</th>
                <th class={tableClasses.headCell}>Falls back to</th>
                <th class={tableClasses.headCell}>
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={environment().locales}>
                {(locale) => {
                  const isDefault = () => locale.code === environment().defaultLocale;
                  return (
                    <tr class={tableClasses.row}>
                      <td class={tableClasses.cell}>
                        <div class="flex items-center gap-2.5">
                          <span class="flex size-7 shrink-0 items-center justify-center rounded-md border border-line bg-canvas text-muted">
                            <Icon name="globe" class="size-3.5" />
                          </span>
                          <span class="font-medium">{locale.displayName}</span>
                          <Show when={isDefault()}>
                            <Badge tone="info">Default</Badge>
                          </Show>
                        </div>
                      </td>
                      <td class={tableClasses.cell}>
                        <Mono>{locale.code}</Mono>
                      </td>
                      <td class={`${tableClasses.cell} text-[0.8125rem] text-muted`}>
                        <Show when={locale.fallbacks.length > 0} fallback="—">
                          <span class="inline-flex flex-wrap items-center gap-1">
                            <For each={locale.fallbacks}>
                              {(code, index) => (
                                <>
                                  <Show when={index() > 0}>
                                    <Icon name="arrowRight" class="size-3" />
                                  </Show>
                                  <span title={nameOf(code)}>{nameOf(code)}</span>
                                </>
                              )}
                            </For>
                          </span>
                        </Show>
                      </td>
                      <td class={`${tableClasses.cell} w-px`}>
                        <Show when={canEdit()}>
                          <div class="flex items-center justify-end gap-1">
                            <div class={REVEAL_ON_HOVER}>
                              <LocaleDrawer locale={locale} save={save} />
                            </div>
                            <Show when={!isDefault()}>
                              <RowMenu label={`Actions for locale ${locale.code}`}>
                                <MenuItem
                                  onSelect={() =>
                                    void save(
                                      environment().locales,
                                      locale.code,
                                      `${locale.displayName} is the default locale`,
                                    )
                                  }
                                >
                                  <MenuItemIcon>
                                    <Icon name="star" class="size-4" />
                                  </MenuItemIcon>
                                  Make default
                                </MenuItem>
                                <MenuSeparator />
                                <MenuItem
                                  destructive
                                  aria-label={`Remove locale ${locale.code}`}
                                  onSelect={() => void remove(locale.code)}
                                >
                                  <MenuItemIcon>
                                    <Icon name="trash" class="size-4" />
                                  </MenuItemIcon>
                                  Remove locale
                                </MenuItem>
                              </RowMenu>
                            </Show>
                          </div>
                        </Show>
                      </td>
                    </tr>
                  );
                }}
              </For>
            </tbody>
          </table>
        </div>
      </Card>
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
  );
}

interface LocaleFormValues extends Record<string, unknown> {
  code: string;
  displayName: string;
  fallbacks: string[];
}

/** Adds a locale, or edits `locale` when given. A locale's code can't change. */
function LocaleDrawer(props: { locale?: Locale; save: SaveLocales }) {
  const workspace = useWorkspace();
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const environment = () => workspace().environment;

  const initialValues = (): LocaleFormValues => ({
    code: props.locale?.code ?? "",
    displayName: props.locale?.displayName ?? "",
    fallbacks: props.locale?.fallbacks ?? [environment().defaultLocale],
  });

  const form = createForm<LocaleFormValues>({
    defaultValues: initialValues(),
    onSubmit: async (values) => {
      const locale: Locale = {
        code: values.code.trim(),
        displayName: values.displayName.trim(),
        fallbacks: values.fallbacks,
      };
      const locales = props.locale
        ? environment().locales.map((existing) =>
            existing.code === locale.code ? locale : existing,
          )
        : [...environment().locales, locale];
      const message = await props.save(
        locales,
        environment().defaultLocale,
        `${props.locale ? "Updated" : "Added"} ${locale.displayName}`,
      );
      setError(message);
      if (message === null) setOpen(false);
    },
  });

  return (
    <FormDrawer
      trigger={props.locale ? "Edit" : "Add locale"}
      triggerLabel={props.locale ? `Edit locale ${props.locale.code}` : undefined}
      triggerVariant={props.locale ? "ghost" : "solid"}
      triggerSize={props.locale ? "sm" : "md"}
      title={props.locale ? `Edit ${props.locale.displayName}` : "Add locale"}
      description={
        props.locale
          ? "A locale's code can't change; its name and fallbacks can."
          : `Adds a locale to the ${environment().displayName} environment.`
      }
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initialValues());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.locale ? "Save locale" : "Add locale"}
      submitting={form.isSubmitting()}
    >
      <TextField
        label="Code"
        description="A language tag, like de, pt-BR or zh-Hant."
        placeholder="de"
        disabled={props.locale !== undefined}
        value={form.values().code}
        onValueChange={(value) => form.setValue("code", value)}
      />
      <TextField
        label="Name"
        placeholder="German"
        value={form.values().displayName}
        onValueChange={(value) => form.setValue("displayName", value)}
      />
      <MultiSelectField
        label="Fallbacks"
        description="Used in this order when a localized value is missing."
        placeholder="None"
        options={environment()
          .locales.filter((locale) => locale.code !== form.values().code.trim())
          .map((locale) => ({
            value: locale.code,
            label: `${locale.displayName} (${locale.code})`,
          }))}
        value={form.values().fallbacks}
        onValueChange={(value) => form.setValue("fallbacks", value)}
      />
      <FormError message={error()} />
    </FormDrawer>
  );
}
