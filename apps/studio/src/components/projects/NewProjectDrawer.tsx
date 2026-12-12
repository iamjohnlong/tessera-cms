import { useNavigate } from "@tanstack/solid-router";
import { useConvexMutation } from "@tessera-cms/convex-solid";
import { PROJECT_TEMPLATES, slugify } from "@tessera-cms/core";
import { Button, Icon, type IconName, SwitchField, TextField } from "@tessera-cms/ui";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "@ui-sdk/solid/drawer";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { z } from "zod";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { SavedSampleSwitch, SavedTemplateTiles } from "./SavedTemplates";

/** Each starter template's tile icon, by template id. */
const TEMPLATE_ICONS: Record<string, IconName> = {
  blank: "plus",
  blog: "pencil",
  docs: "fileText",
  marketing: "layoutGrid",
  ecommerce: "box",
  multiBrand: "layers",
};

const newProjectSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => t("newProjectDrawer.aProjectNeedsAName") }),
  slug: z.string().regex(/^[a-z0-9](?:[a-z0-9-]{0,46}[a-z0-9])?$/, {
    error: () => t("newProjectDrawer.lowercaseLettersDigitsAndDashes"),
  }),
  template: z.string(),
  sampleContent: z.boolean(),
});

/**
 * The "New project" sheet: name, slug and a starter template (MOD-13). A template's schema is
 * applied as one changeset; its sample entries come along when "Include sample content" is on.
 */
export function NewProjectDrawer(props: { open: boolean; onOpenChange: (open: boolean) => void }) {
  const createProject = useConvexMutation(api.projects.create);
  const navigate = useNavigate();
  const [slugEdited, setSlugEdited] = createSignal(false);

  const form = createForm({
    defaultValues: { name: "", slug: "", template: "blank", sampleContent: true },
    schema: newProjectSchema,
    onSubmit: async (values) => {
      try {
        await createProject({
          name: values.name,
          slug: values.slug,
          ...(values.template === "blank"
            ? {}
            : { template: { id: values.template, sampleContent: values.sampleContent } }),
        });
        toast(t("newProjectDrawer.projectCreated"), { description: values.name });
        props.onOpenChange(false);
        form.reset();
        setSlugEdited(false);
        void navigate({
          to: "/projects/$slug",
          params: { slug: values.slug },
          search: { env: "main" },
        });
      } catch (error) {
        const appError = toAppError(error);
        if (appError.code === "CONFLICT") form.setErrors({ slug: appError.message });
        else form.setErrors(fieldErrorsOf(appError));
        toast(
          appError.code === "FORBIDDEN"
            ? t("newProjectDrawer.notAllowed")
            : t("newProjectDrawer.couldntCreateTheProject"),
          {
            description: appError.message,
          },
        );
      }
    },
  });
  const selected = () =>
    PROJECT_TEMPLATES.find((template) => template.id === form.values().template);

  return (
    <Drawer side="end" open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DrawerTrigger data-variant="solid">{t("newProjectDrawer.newProject")}</DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent class="w-[44rem] max-w-[95vw] gap-0 p-0">
        <form
          class="flex h-full min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            void form.submit();
          }}
        >
          <header class="flex flex-col gap-1 border-b border-line px-6 py-5">
            <DrawerTitle class="text-base font-semibold tracking-tight">
              {t("newProjectDrawer.newProject")}
            </DrawerTitle>
            <DrawerDescription class="text-[0.8125rem] text-muted">
              {t("newProjectDrawer.aProjectHoldsItsOwnSchema")}
            </DrawerDescription>
          </header>
          <div class="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto px-6 py-5">
            <div class="grid gap-4 sm:grid-cols-2">
              <TextField
                label={t("common.name")}
                name="name"
                value={form.values().name}
                onValueChange={(value) => {
                  form.setValue("name", value);
                  if (!slugEdited()) form.setValue("slug", slugify(value));
                }}
                error={form.errors().name}
              />
              <TextField
                label={t("common.slug")}
                name="slug"
                description={t("newProjectDrawer.usedInUrlsAndTheApi")}
                value={form.values().slug}
                onValueChange={(value) => {
                  setSlugEdited(true);
                  form.setValue("slug", value);
                }}
                error={form.errors().slug}
              />
            </div>
            <fieldset class="flex flex-col gap-3">
              <legend class="mb-3 text-sm font-medium">{t("common.template")}</legend>
              <div class="grid gap-3 sm:grid-cols-2">
                <For each={PROJECT_TEMPLATES}>
                  {(template) => {
                    const entryModels = () =>
                      template.models.filter((model) => model.kind !== "component");
                    const componentCount = () => template.models.length - entryModels().length;
                    return (
                      <label class="group/tpl relative flex cursor-pointer flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs transition-[border-color,box-shadow,background-color] hover:border-zinc-300 has-[:checked]:border-brand has-[:checked]:bg-brand-soft/40 has-[:checked]:ring-1 has-[:checked]:ring-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand dark:hover:border-zinc-700 dark:has-[:checked]:border-brand">
                        <input
                          type="radio"
                          name="template"
                          value={template.id}
                          class="sr-only"
                          checked={form.values().template === template.id}
                          onChange={() => form.setValue("template", template.id)}
                        />
                        <span class="flex items-start gap-3">
                          <span
                            aria-hidden="true"
                            class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted group-has-[:checked]/tpl:border-brand/30 group-has-[:checked]/tpl:bg-surface group-has-[:checked]/tpl:text-brand"
                          >
                            <Icon name={TEMPLATE_ICONS[template.id] ?? "box"} class="size-4" />
                          </span>
                          <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                            <span class="text-sm font-semibold">{template.name}</span>
                            <span class="text-[0.8125rem] leading-snug text-muted">
                              {template.description}
                            </span>
                          </span>
                          <Icon
                            name="circleCheck"
                            class="size-4 shrink-0 text-brand opacity-0 group-has-[:checked]/tpl:opacity-100"
                          />
                        </span>
                        <Show when={template.models.length > 0}>
                          <span class="flex flex-wrap items-center gap-1">
                            <For each={entryModels()}>
                              {(model) => (
                                <span class="inline-flex items-center rounded px-1.5 py-px text-[11px] leading-4 font-medium text-zinc-600 bg-zinc-100 dark:bg-white/6 dark:text-zinc-400">
                                  {model.displayName}
                                </span>
                              )}
                            </For>
                            <span class="text-[11px] text-muted">
                              {t("newProjectDrawer.components", {
                                componentCount: componentCount(),
                              })}
                              <Show when={template.enumerations.length > 0}>
                                {t("newProjectDrawer.enums", {
                                  count: template.enumerations.length,
                                })}
                              </Show>
                            </span>
                          </span>
                        </Show>
                      </label>
                    );
                  }}
                </For>
                {/* Templates saved from projects (convex/savedTemplates.ts, docs/PROJECTS.md). */}
                <SavedTemplateTiles
                  value={form.values().template}
                  onSelect={(id) => form.setValue("template", id)}
                />
              </div>
            </fieldset>
            <Show when={(selected()?.samples.length ?? 0) > 0}>
              <SwitchField
                label={t("common.includeSampleContent")}
                name="sampleContent"
                description={t("newProjectDrawer.addsExampleEntriesMostOfThem", {
                  count: selected()?.samples.length,
                })}
                checked={form.values().sampleContent}
                onCheckedChange={(checked) => form.setValue("sampleContent", checked)}
              />
            </Show>
            <SavedSampleSwitch
              value={form.values().template}
              checked={form.values().sampleContent}
              onCheckedChange={(checked) => form.setValue("sampleContent", checked)}
            />
          </div>
          <footer class="flex justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-3.5">
            <DrawerClose>{t("common.cancel")}</DrawerClose>
            <Button type="submit" variant="solid" disabled={form.isSubmitting()}>
              {t("newProjectDrawer.createProject")}
            </Button>
          </footer>
        </form>
      </DrawerContent>
    </Drawer>
  );
}
