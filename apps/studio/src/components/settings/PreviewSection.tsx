import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { checkPreviewTemplate, PREVIEW_PLACEHOLDERS } from "@tessera-cms/core";
import {
  Card,
  EmptyState,
  FormDrawer,
  Icon,
  RelativeTime,
  SelectField,
  TextAreaField,
  TextField,
  tableClasses,
} from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  Mono,
  REVEAL_ON_HOVER,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

const placeholderHelp = () =>
  t("previewSection.placeholderHelp", {
    placeholders: Object.keys(PREVIEW_PLACEHOLDERS)
      .map((name) => `{${name}}`)
      .join(", "),
  });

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
  const confirm = createConfirm<Confirmation>();
  const canManage = () => workspace().permissions.includes("settings:write");
  const modelName = (modelId: string) =>
    workspace().snapshot.models.find((model) => model.id === modelId)?.displayName ?? modelId;
  /** A row's accessible name: its model and name, since models share names like "Website". */
  const rowName = (url: { modelId: string; name: string }) =>
    `${modelName(url.modelId)} · ${url.name}`;

  const onRemove = async (previewUrlId: Id<"previewUrls">, name: string) => {
    const confirmed = await confirm({
      title: t("previewSection.remove", { name }),
      description: t("previewSection.editorsWontSeeThisPreviewAny"),
      action: t("previewSection.removeUrl"),
    });
    if (!confirmed) return;
    try {
      await removeUrl({ previewUrlId });
      toast(t("previewSection.previewUrlRemoved"), { description: name });
    } catch (error) {
      toast(t("previewSection.couldntRemoveTheUrl"), { description: toAppError(error).message });
    }
  };

  const onRevoke = async (tokenId: Id<"apiTokens">, name: string) => {
    const confirmed = await confirm({
      title: t("previewSection.revoke", { name }),
      description: t("previewSection.theLinkStopsWorkingForEveryone"),
      action: t("previewSection.revokeLink"),
    });
    if (!confirmed) return;
    try {
      await revokeLink({ tokenId });
      toast(t("previewSection.previewLinkRevoked"), { description: name });
    } catch (error) {
      toast(t("previewSection.couldntRevokeTheLink"), { description: toAppError(error).message });
    }
  };

  return (
    <SettingsSection
      id="previews"
      title={t("previewSection.previews")}
      description={t("previewSection.whereYourSiteShowsAnEntry")}
      actions={
        <Show when={canManage()} fallback={<ViewOnlyBadge permission="settings:write" />}>
          <PreviewUrlDrawer />
        </Show>
      }
    >
      <Card title={t("previewSection.previewUrls")} flush>
        <Loading fallback={<RowsSkeleton />}>
          <Show
            when={urls.data.length > 0}
            fallback={
              <EmptyState
                icon="eye"
                title={t("previewSection.noPreviewUrlsYet")}
                description={t("previewSection.addOnePerModelSoEditors")}
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label={t("previewSection.previewUrls")}>
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>{t("common.model")}</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                      {t("common.name")}
                    </th>
                    <th class={tableClasses.headCell}>URL</th>
                    <th class={tableClasses.headCell}>
                      <span class="sr-only">{t("common.actions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={urls.data}>
                    {(url) => (
                      <tr class={tableClasses.row}>
                        <td class={`${tableClasses.cell} font-medium min-w-32 wrap-anywhere`}>
                          {modelName(url.modelId)}
                        </td>
                        <td
                          class={`${tableClasses.cell} whitespace-nowrap text-muted ${tableClasses.hideBelow.sm}`}
                        >
                          {url.name}
                        </td>
                        <td class={`${tableClasses.cell} max-w-0 w-full`}>
                          <span
                            class="block font-mono text-xs break-all text-muted"
                            title={url.template}
                          >
                            <For each={url.template.split(/(\{[^}]+\})/)}>
                              {(part) => (
                                <Show when={part.startsWith("{")} fallback={part}>
                                  <span class="text-brand">{part}</span>
                                </Show>
                              )}
                            </For>
                          </span>
                        </td>
                        <td class={`${tableClasses.cell} w-px`}>
                          <Show when={canManage()}>
                            <div class="flex items-center justify-end gap-1">
                              <div class={REVEAL_ON_HOVER}>
                                <PreviewUrlDrawer url={url} rowName={rowName(url)} />
                              </div>
                              <RowMenu
                                label={t("previewSection.actionsForPreviewUrl", {
                                  name: rowName(url),
                                })}
                              >
                                <MenuItem
                                  destructive
                                  aria-label={t("previewSection.removePreviewUrl", {
                                    name: rowName(url),
                                  })}
                                  onSelect={() => void onRemove(url._id, url.name)}
                                >
                                  <MenuItemIcon>
                                    <Icon name="trash" class="size-4" />
                                  </MenuItemIcon>
                                  {t("previewSection.removeUrl")}
                                </MenuItem>
                              </RowMenu>
                            </div>
                          </Show>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Loading>
      </Card>
      <Card
        title={t("previewSection.sharedPreviewLinks")}
        description={t("previewSection.linksThatLetPeopleWithoutAn")}
        flush
      >
        <Loading fallback={<RowsSkeleton rows={2} />}>
          <Show
            when={links.data.length > 0}
            fallback={
              <EmptyState
                icon="link"
                title={t("previewSection.noActiveLinks")}
                description={t("previewSection.shareOneFromAnEntrysPreview")}
              />
            }
          >
            <div class={tableClasses.scroller}>
              <table class={tableClasses.table} aria-label={t("previewSection.sharedPreviewLinks")}>
                <thead class={tableClasses.head}>
                  <tr>
                    <th class={tableClasses.headCell}>{t("common.name")}</th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                      {t("common.token")}
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                      {t("common.created")}
                    </th>
                    <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                      {t("common.expires")}
                    </th>
                    <th class={tableClasses.headCell}>
                      <span class="sr-only">{t("common.actions")}</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  <For each={links.data}>
                    {(link) => (
                      <tr class={tableClasses.row}>
                        <td class={`${tableClasses.cell} font-medium`}>{link.name}</td>
                        <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                          <Mono>{link.prefix}••••••••</Mono>
                        </td>
                        <td
                          class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.md}`}
                        >
                          <RelativeTime time={link._creationTime} />
                        </td>
                        <td
                          class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.sm}`}
                        >
                          <RelativeTime time={link.expiresAt} />
                        </td>
                        <td class={`${tableClasses.cell} w-px`}>
                          <Show when={link.createdByMe || canManage()}>
                            <div class="flex justify-end">
                              <RowMenu
                                label={t("previewSection.actionsForPreviewLink", {
                                  name: link.name,
                                })}
                              >
                                <MenuItem
                                  destructive
                                  aria-label={t("previewSection.revokePreviewLink", {
                                    name: link.name,
                                  })}
                                  onSelect={() => void onRevoke(link._id, link.name)}
                                >
                                  <MenuItemIcon>
                                    <Icon name="x" class="size-4" />
                                  </MenuItemIcon>
                                  {t("previewSection.revokeLink")}
                                </MenuItem>
                              </RowMenu>
                            </div>
                          </Show>
                        </td>
                      </tr>
                    )}
                  </For>
                </tbody>
              </table>
            </div>
          </Show>
        </Loading>
      </Card>
      <ConfirmDialog controller={confirm.controller} />
    </SettingsSection>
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
  /** Tells the row's Edit button apart from the others: model and name. */
  rowName?: string;
}) {
  const workspace = useWorkspace();
  const createUrl = useConvexMutation(api.previews.createUrl);
  const updateUrl = useConvexMutation(api.previews.updateUrl);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const models = () => workspace().snapshot.models.filter((model) => model.kind !== "component");

  const initialValues = (): PreviewUrlValues => ({
    modelId: props.url?.modelId ?? models()[0]?.id ?? "",
    name: props.url?.name ?? t("previewSection.website"),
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
        toast(
          props.url ? t("previewSection.previewUrlSaved") : t("previewSection.previewUrlAdded"),
          { description: values.name },
        );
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
      trigger={props.url ? t("common.edit") : t("previewSection.addPreviewUrl")}
      triggerLabel={
        props.url
          ? t("previewSection.editPreviewUrl", { name: props.rowName ?? props.url.name })
          : undefined
      }
      triggerVariant={props.url ? "ghost" : "solid"}
      triggerSize={props.url ? "sm" : "md"}
      title={
        props.url
          ? t("previewSection.edit", { name: props.url.name })
          : t("previewSection.addPreviewUrl")
      }
      description={t("previewSection.whereYourSiteShowsAnEntry2")}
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
      submitLabel={props.url ? t("previewSection.saveUrl") : t("previewSection.addUrl")}
      submitting={form.isSubmitting()}
    >
      <Show when={!props.url}>
        <SelectField
          label={t("common.model")}
          options={models().map((model) => ({ value: model.id, label: model.displayName }))}
          value={form.values().modelId}
          error={form.errors().modelId}
          onValueChange={(value) => form.setValue("modelId", value ?? "")}
        />
      </Show>
      <TextField
        label={t("common.name")}
        description={t("previewSection.shownWhenAModelHasSeveral")}
        value={form.values().name}
        error={form.errors().name}
        onValueChange={(value) => form.setValue("name", value)}
      />
      <TextAreaField
        label="URL"
        description={placeholderHelp()}
        rows={3}
        value={form.values().template}
        error={form.errors().template}
        onValueChange={(value) => form.setValue("template", value)}
      />
      <FormError message={error()} />
    </FormDrawer>
  );
}
