import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { checkPreviewTemplate, PREVIEW_PLACEHOLDERS } from "@tessera/core";
import {
  Button,
  FormDrawer,
  SelectField,
  TextAreaField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";

const PLACEHOLDER_HELP = `Use {apiId} for a field's value, plus ${Object.keys(PREVIEW_PLACEHOLDERS)
  .map((name) => `{${name}}`)
  .join(", ")}. Pass {token} to your site: it reads drafts.`;

const formatTime = (time: number) => new Date(time).toLocaleString();

/** Preview URLs per model, and the shared preview links that are still valid. */
export function PreviewSection() {
  const workspace = useWorkspace();
  const environmentId = () => workspace().environment._id;
  const urls = useQuery(() =>
    convexQuery(api.previews.listUrls, { environmentId: environmentId() }),
  );
  const links = useQuery(() =>
    convexQuery(api.previews.listLinks, { environmentId: environmentId() }),
  );
  const removeUrl = useConvexMutation(api.previews.removeUrl);
  const revokeLink = useConvexMutation(api.previews.revokeLink);
  const confirm = createConfirm<{ title: string; description: string; action: string }>();
  const canManage = () => workspace().permissions.includes("settings:write");
  const modelName = (modelId: string) =>
    workspace().snapshot.models.find((model) => model.id === modelId)?.displayName ?? modelId;

  const onRemove = async (previewUrlId: Id<"previewUrls">, name: string) => {
    const confirmed = await confirm({
      title: `Remove ${name}?`,
      description: "Editors won't see this preview any more.",
      action: "Remove URL",
    });
    if (!confirmed) return;
    try {
      await removeUrl({ previewUrlId });
      toast("Preview URL removed", { description: name });
    } catch (error) {
      toast("Couldn't remove the URL", { description: toAppError(error).message });
    }
  };

  const onRevoke = async (tokenId: Id<"apiTokens">, name: string) => {
    const confirmed = await confirm({
      title: `Revoke ${name}?`,
      description: "The link stops working for everyone who has it.",
      action: "Revoke link",
    });
    if (!confirmed) return;
    try {
      await revokeLink({ tokenId });
      toast("Preview link revoked", { description: name });
    } catch (error) {
      toast("Couldn't revoke the link", { description: toAppError(error).message });
    }
  };

  return (
    <section id="previews" class="flex flex-col gap-4" aria-labelledby="previews-heading">
      <div class="flex items-center justify-between gap-4">
        <div>
          <h2 id="previews-heading" class="text-lg font-semibold">
            Previews
          </h2>
          <p class="text-sm text-muted">
            Where your site shows an entry. Editors see it next to the editor, with drafts.
          </p>
        </div>
        <Show when={canManage()}>
          <PreviewUrlDrawer />
        </Show>
      </div>
      <Loading fallback={<Spinner />}>
        <table class={tableClasses.table} aria-label="Preview URLs">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Model</th>
              <th class={tableClasses.headCell}>Name</th>
              <th class={tableClasses.headCell}>URL</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For
              each={urls.data}
              fallback={
                <tr>
                  <td colspan={4} class="px-3 py-6 text-center text-muted">
                    No preview URLs yet.
                  </td>
                </tr>
              }
            >
              {(url) => (
                <tr class={tableClasses.row}>
                  <td class={tableClasses.cell}>{modelName(url.modelId)}</td>
                  <td class={tableClasses.cell}>{url.name}</td>
                  <td
                    class={`${tableClasses.cell} max-w-72 truncate font-mono text-xs`}
                    title={url.template}
                  >
                    {url.template}
                  </td>
                  <td class={`${tableClasses.cell} text-right`}>
                    <Show when={canManage()}>
                      <div class="flex justify-end gap-2">
                        <PreviewUrlDrawer url={url} />
                        <Button
                          variant="outline"
                          aria-label={`Remove preview URL ${url.name}`}
                          onClick={() => void onRemove(url._id, url.name)}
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
        <h3 class="mt-2 text-sm font-semibold">Shared preview links</h3>
        <table class={tableClasses.table} aria-label="Shared preview links">
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>Name</th>
              <th class={tableClasses.headCell}>Token</th>
              <th class={tableClasses.headCell}>Created</th>
              <th class={tableClasses.headCell}>Expires</th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For
              each={links.data}
              fallback={
                <tr>
                  <td colspan={5} class="px-3 py-6 text-center text-muted">
                    No active links. Share one from an entry's preview.
                  </td>
                </tr>
              }
            >
              {(link) => (
                <tr class={tableClasses.row}>
                  <td class={tableClasses.cell}>{link.name}</td>
                  <td class={`${tableClasses.cell} font-mono text-xs`}>{link.prefix}…</td>
                  <td class={`${tableClasses.cell} text-muted`}>
                    {formatTime(link._creationTime)}
                  </td>
                  <td class={`${tableClasses.cell} text-muted`}>{formatTime(link.expiresAt)}</td>
                  <td class={`${tableClasses.cell} text-right`}>
                    <Show when={link.createdByMe || canManage()}>
                      <Button
                        variant="outline"
                        aria-label={`Revoke preview link ${link.name}`}
                        onClick={() => void onRevoke(link._id, link.name)}
                      >
                        Revoke
                      </Button>
                    </Show>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </Loading>
      <AlertDialog controller={confirm.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ title: string; description: string; action: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                {state.payload?.title}
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                {state.payload?.description}
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>Cancel</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  {state.payload?.action}
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}

interface PreviewUrlValues extends Record<string, unknown> {
  modelId: string;
  name: string;
  template: string;
}

/** Adds a preview URL, or edits `url` when given (its model stays). */
function PreviewUrlDrawer(props: {
  url?: { _id: Id<"previewUrls">; modelId: string; name: string; template: string };
}) {
  const workspace = useWorkspace();
  const createUrl = useConvexMutation(api.previews.createUrl);
  const updateUrl = useConvexMutation(api.previews.updateUrl);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const models = () => workspace().snapshot.models.filter((model) => model.kind !== "component");

  const initialValues = (): PreviewUrlValues => ({
    modelId: props.url?.modelId ?? models()[0]?.id ?? "",
    name: props.url?.name ?? "Website",
    template: props.url?.template ?? "",
  });

  const form = createForm<PreviewUrlValues>({
    defaultValues: initialValues(),
    onSubmit: async (values) => {
      const model = models().find((candidate) => candidate.id === values.modelId);
      if (!model) {
        form.setErrors({ modelId: "Choose a model" });
        return;
      }
      const problem = checkPreviewTemplate(values.template.trim(), model);
      if (problem) {
        form.setErrors({ template: problem });
        return;
      }
      try {
        if (props.url) {
          await updateUrl({
            previewUrlId: props.url._id,
            name: values.name,
            template: values.template,
          });
        } else {
          await createUrl({
            environmentId: workspace().environment._id,
            modelId: values.modelId,
            name: values.name,
            template: values.template,
          });
        }
        toast(props.url ? "Preview URL saved" : "Preview URL added", { description: values.name });
        setOpen(false);
      } catch (cause) {
        const appError = toAppError(cause);
        const fieldErrors = fieldErrorsOf(appError);
        form.setErrors(fieldErrors);
        setError(Object.keys(fieldErrors).length > 0 ? null : appError.message);
      }
    },
  });

  return (
    <FormDrawer
      trigger={props.url ? "Edit" : "Add preview URL"}
      triggerLabel={props.url ? `Edit preview URL ${props.url.name}` : undefined}
      triggerVariant={props.url ? "outline" : "solid"}
      title={props.url ? `Edit ${props.url.name}` : "Add preview URL"}
      description="Where your site shows an entry of this model."
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initialValues());
          form.setErrors({});
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={props.url ? "Save URL" : "Add URL"}
      submitting={form.isSubmitting()}
    >
      <Show when={!props.url}>
        <SelectField
          label="Model"
          options={models().map((model) => ({ value: model.id, label: model.displayName }))}
          value={form.values().modelId}
          error={form.errors().modelId}
          onValueChange={(value) => form.setValue("modelId", value ?? "")}
        />
      </Show>
      <TextField
        label="Name"
        description="Shown when a model has several, like “Website” or “App”."
        value={form.values().name}
        error={form.errors().name}
        onValueChange={(value) => form.setValue("name", value)}
      />
      <TextAreaField
        label="URL"
        description={PLACEHOLDER_HELP}
        rows={3}
        value={form.values().template}
        error={form.errors().template}
        onValueChange={(value) => form.setValue("template", value)}
      />
      <Show when={error()}>
        <p role="alert" class="text-xs text-red-600">
          {error()}
        </p>
      </Show>
    </FormDrawer>
  );
}
