import { createFileRoute, useNavigate } from "@tanstack/solid-router";
import { useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, FormDrawer, MultiSelectField, TextField } from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { ApiTokensSection } from "~/components/settings/ApiTokensSection";
import { MembersSection } from "~/components/settings/MembersSection";
import { PreviewSection } from "~/components/settings/PreviewSection";
import { RolesSection } from "~/components/settings/RolesSection";
import { WebhooksSection } from "~/components/settings/WebhooksSection";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace, type Workspace } from "~/lib/workspace";

export const Route = createFileRoute("/_authed/projects/$slug/settings")({
  ssr: false,
  component: SettingsPage,
});

type Locale = Workspace["environment"]["locales"][number];

function SettingsPage() {
  const workspace = useWorkspace();
  return (
    <div class="flex max-w-3xl flex-col gap-10 p-6">
      <h1 class="text-xl font-semibold">Settings</h1>
      <LocalesSection />
      <PreviewSection />
      <MembersSection />
      <Show when={workspace().permissions.includes("members:manage")}>
        <RolesSection />
      </Show>
      <Show when={workspace().permissions.includes("settings:write")}>
        <ApiTokensSection />
        <WebhooksSection />
      </Show>
      <Show when={workspace().permissions.includes("project:admin")}>
        <DangerZone />
      </Show>
    </div>
  );
}

/** Saves the environment's locales; resolves to an error message, or null on success. */
type SaveLocales = (
  locales: Locale[],
  defaultLocale: string,
  success: string,
) => Promise<string | null>;

function LocalesSection() {
  const workspace = useWorkspace();
  const updateLocales = useConvexMutation(api.environments.updateLocales);
  const confirmRemove = createConfirm<{ code: string }>();
  const environment = () => workspace().environment;
  const canEdit = () => workspace().permissions.includes("settings:write");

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
    if (!(await confirmRemove({ code }))) return;
    const locales = environment()
      .locales.filter((locale) => locale.code !== code)
      .map((locale) => ({ ...locale, fallbacks: locale.fallbacks.filter((f) => f !== code) }));
    await save(locales, environment().defaultLocale, `Removed ${code}`);
  };

  return (
    <section class="flex flex-col gap-4" aria-labelledby="locales-heading">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 id="locales-heading" class="text-lg font-semibold">
            Locales
          </h2>
          <p class="text-sm text-muted">
            Localized fields hold a value per locale. A missing value falls back through the
            locale's fallbacks, in order.
          </p>
        </div>
        <Show when={canEdit()}>
          <LocaleDrawer save={save} />
        </Show>
      </div>
      <table class="w-full border-collapse text-sm" aria-label="Locales">
        <thead class="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
          <tr>
            <th class="px-3 py-2 font-medium">Code</th>
            <th class="px-3 py-2 font-medium">Name</th>
            <th class="px-3 py-2 font-medium">Falls back to</th>
            <th class="px-3 py-2 font-medium">
              <span class="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={environment().locales}>
            {(locale) => (
              <tr class="border-b border-line">
                <td class="px-3 py-2">
                  <span class="font-mono">{locale.code}</span>
                  <Show when={locale.code === environment().defaultLocale}>
                    {" "}
                    <Badge tone="info">default</Badge>
                  </Show>
                </td>
                <td class="px-3 py-2">{locale.displayName}</td>
                <td class="px-3 py-2 text-muted">{locale.fallbacks.join(" → ") || "—"}</td>
                <td class="px-3 py-2">
                  <Show when={canEdit()}>
                    <div class="flex justify-end gap-1">
                      <Show when={locale.code !== environment().defaultLocale}>
                        <Button
                          variant="outline"
                          onClick={() =>
                            void save(
                              environment().locales,
                              locale.code,
                              `${locale.displayName} is the default locale`,
                            )
                          }
                        >
                          Make default
                        </Button>
                      </Show>
                      <LocaleDrawer locale={locale} save={save} />
                      <Button
                        variant="outline"
                        aria-label={`Remove locale ${locale.code}`}
                        disabled={locale.code === environment().defaultLocale}
                        onClick={() => void remove(locale.code)}
                      >
                        Remove
                      </Button>
                    </div>
                  </Show>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <AlertDialog controller={confirmRemove.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ code: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Remove {state.payload?.code}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                A locale that still has content can't be removed; delete or unpublish its content
                first.
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  Remove locale
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </section>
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
      triggerVariant={props.locale ? "outline" : "solid"}
      title={props.locale ? `Edit ${props.locale.displayName}` : "Add locale"}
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
        disabled={props.locale !== undefined}
        value={form.values().code}
        onValueChange={(value) => form.setValue("code", value)}
      />
      <TextField
        label="Name"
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
      <Show when={error()}>
        <p role="alert" class="text-xs text-red-600">
          {error()}
        </p>
      </Show>
    </FormDrawer>
  );
}

function DangerZone() {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const removeProject = useConvexMutation(api.projects.remove);
  const [confirmSlug, setConfirmSlug] = createSignal("");
  const project = () => workspace().project;

  return (
    <section
      class="flex flex-col gap-3 rounded-lg border border-red-200 p-4"
      aria-labelledby="danger-heading"
    >
      <h2 id="danger-heading" class="text-lg font-semibold text-red-700">
        Danger zone
      </h2>
      <div class="flex items-center justify-between gap-4">
        <p class="text-sm text-muted">
          Deleting the project removes its schema, content, versions and members for everyone.
        </p>
        <AlertDialog
          pendingAnnouncement="Deleting project"
          onOpenChange={(open, details) => {
            if (open) setConfirmSlug("");
            if (!open && details.reason === "action") void navigate({ to: "/projects" });
          }}
        >
          <AlertDialogTrigger data-variant="destructive">Delete project</AlertDialogTrigger>
          <AlertDialogBackdrop />
          <AlertDialogContent>
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                Delete {project().name}?
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                This can't be undone. Type <span class="font-mono">{project().slug}</span> to
                confirm.
              </AlertDialogDescription>
              <TextField
                label="Project slug"
                value={confirmSlug()}
                onValueChange={setConfirmSlug}
              />
              <AlertDialogClose
                data-variant="destructive"
                value="confirm"
                disabled={confirmSlug() !== project().slug}
                action={async () => {
                  try {
                    await removeProject({ projectId: project()._id, confirmSlug: confirmSlug() });
                    toast("Project deleted", { description: project().name });
                  } catch (error) {
                    throw new Error(toAppError(error).message);
                  }
                }}
                render={(props, state) => (
                  <div class="flex flex-col gap-2">
                    <Show when={state.error instanceof Error}>
                      <p role="alert" class="text-xs text-red-600">
                        {state.error instanceof Error ? state.error.message : ""}
                      </p>
                    </Show>
                    <div class="flex justify-end gap-2">
                      <AlertDialogClose>Cancel</AlertDialogClose>
                      <button {...props}>{state.pending ? "Deleting…" : "Delete project"}</button>
                    </div>
                  </div>
                )}
              />
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    </section>
  );
}
