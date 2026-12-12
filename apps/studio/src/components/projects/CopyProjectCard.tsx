import { useNavigate } from "@tanstack/solid-router";
import { useConvexMutation } from "@tessera-cms/convex-solid";
import { slugify } from "@tessera-cms/core";
import {
  Button,
  Card,
  FormDrawer,
  Icon,
  SwitchField,
  TextAreaField,
  TextField,
} from "@tessera-cms/ui";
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
import { createSignal, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { CloneProgress } from "./CloneProgress";

/**
 * Settings → General → "Copy this project" (ORG-03, docs/PROJECTS.md): clone the project into a
 * new one, or save this environment as a template for new projects.
 */
export function CopyProjectCard() {
  const workspace = useWorkspace();
  const canClone = () => workspace().permissions.includes("project:admin");
  const canSaveTemplate = () => workspace().permissions.includes("settings:write");

  return (
    <Show when={canClone() || canSaveTemplate()}>
      <Card
        title={t("copyProjectCard.copyThisProject")}
        description={t("copyProjectCard.startAnotherProjectFromThisOne")}
        flush
      >
        <div class="divide-y divide-line">
          <Show when={canClone()}>
            <div class="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div class="flex min-w-0 flex-col gap-0.5">
                <p class="text-sm font-medium">{t("copyProjectCard.cloneProject")}</p>
                <p class="text-[0.8125rem] text-muted">
                  {t("copyProjectCard.everyEnvironmentsSchemaAndSettingsRoles")}
                </p>
              </div>
              <CloneProjectDrawer />
            </div>
          </Show>
          <Show when={canSaveTemplate()}>
            <div class="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div class="flex min-w-0 flex-col gap-0.5">
                <p class="text-sm font-medium">{t("copyProjectCard.saveAsTemplate")}</p>
                <p class="text-[0.8125rem] text-muted">
                  {t("copyProjectCard.sSchemaLocalesStagesBrandKit", {
                    displayName: workspace().environment.displayName,
                  })}
                </p>
              </div>
              <SaveTemplateDrawer />
            </div>
          </Show>
        </div>
      </Card>
    </Show>
  );
}

function CloneProjectDrawer() {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const start = useConvexMutation(api.projectClones.start);
  const [open, setOpen] = createSignal(false);
  const [name, setName] = createSignal("");
  const [slug, setSlug] = createSignal("");
  const [slugEdited, setSlugEdited] = createSignal(false);
  const [includeContent, setIncludeContent] = createSignal(true);
  const [includeVersions, setIncludeVersions] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const [errors, setErrors] = createSignal<FormErrors>({});
  const [started, setStarted] = createSignal<{ projectId: Id<"projects">; slug: string } | null>(
    null,
  );

  const reset = () => {
    const base = t("copyProjectCard.copy", { name: workspace().project.name });
    setName(base);
    setSlug(slugify(base));
    setSlugEdited(false);
    setIncludeContent(true);
    setIncludeVersions(false);
    setErrors({});
    setStarted(null);
  };

  const submit = async () => {
    setSubmitting(true);
    setErrors({});
    try {
      const result = await start({
        sourceProjectId: workspace().project._id,
        name: name(),
        slug: slug(),
        includeContent: includeContent(),
        includeVersions: includeContent() && includeVersions(),
      });
      setStarted(result);
      toast(t("copyProjectCard.cloneStarted"), {
        description: t("copyProjectCard.isBeingCopied", { name: name() }),
      });
    } catch (error) {
      const appError = toAppError(error);
      const byField = fieldErrorsOf(appError);
      setErrors(appError.code === "CONFLICT" ? { slug: appError.message } : byField);
      if (appError.code !== "CONFLICT" && Object.keys(byField).length === 0) {
        toast(t("copyProjectCard.couldntCloneTheProject"), { description: appError.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      side="end"
      open={open()}
      onOpenChange={(next) => {
        if (next) reset();
        setOpen(next);
      }}
    >
      <DrawerTrigger>
        <Icon name="copy" class="size-4" />
        {t("copyProjectCard.cloneProject")}
      </DrawerTrigger>
      <DrawerBackdrop />
      <DrawerContent class="w-[32rem] max-w-[92vw] gap-0 p-0">
        <form
          class="flex h-full min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();
            if (!started()) void submit();
          }}
        >
          <header class="flex flex-col gap-1 border-b border-line px-6 py-5">
            <DrawerTitle class="text-base font-semibold tracking-tight">
              {t("copyProjectCard.clone", { name: workspace().project.name })}
            </DrawerTitle>
            <DrawerDescription class="text-[0.8125rem] text-muted">
              {t("copyProjectCard.aNewProjectWithThisOnes")}
            </DrawerDescription>
          </header>
          <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
            <Show
              when={started()}
              fallback={
                <>
                  <TextField
                    label={t("common.name")}
                    value={name()}
                    error={errors().name}
                    onValueChange={(value) => {
                      setName(value);
                      if (!slugEdited()) setSlug(slugify(value));
                    }}
                  />
                  <TextField
                    label={t("common.slug")}
                    description={t("copyProjectCard.usedInUrlsAndTheApi")}
                    value={slug()}
                    error={errors().slug}
                    onValueChange={(value) => {
                      setSlugEdited(true);
                      setSlug(value);
                    }}
                  />
                  <SwitchField
                    label={t("copyProjectCard.includeContentAndAssets")}
                    description={t("copyProjectCard.entriesInEveryStageTheirDocuments")}
                    checked={includeContent()}
                    onCheckedChange={setIncludeContent}
                  />
                  <Show when={includeContent()}>
                    <SwitchField
                      label={t("copyProjectCard.includeVersionHistory")}
                      description={t("copyProjectCard.everyEntrysPublishedVersions")}
                      checked={includeVersions()}
                      onCheckedChange={setIncludeVersions}
                    />
                  </Show>
                </>
              }
            >
              {(clone) => <CloneProgress projectId={clone().projectId} />}
            </Show>
          </div>
          <footer class="flex justify-end gap-2 border-t border-line bg-canvas/60 px-6 py-3.5">
            <DrawerClose>{started() ? t("common.close") : t("common.cancel")}</DrawerClose>
            <Show
              when={started()}
              fallback={
                <Button type="submit" variant="solid" disabled={submitting()}>
                  {t("copyProjectCard.cloneProject")}
                </Button>
              }
            >
              {(clone) => (
                <Button
                  variant="solid"
                  onClick={() => {
                    setOpen(false);
                    void navigate({
                      to: "/projects/$slug",
                      params: { slug: clone().slug },
                      search: { env: "main" },
                    });
                  }}
                >
                  {t("copyProjectCard.open", { name: name() })}
                  <Icon name="arrowRight" class="size-4" />
                </Button>
              )}
            </Show>
          </footer>
        </form>
      </DrawerContent>
    </Drawer>
  );
}

function SaveTemplateDrawer() {
  const workspace = useWorkspace();
  const save = useConvexMutation(api.savedTemplates.save);
  const [open, setOpen] = createSignal(false);
  const [name, setName] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [includeContent, setIncludeContent] = createSignal(false);
  const [submitting, setSubmitting] = createSignal(false);
  const [errors, setErrors] = createSignal<FormErrors>({});

  const submit = async () => {
    setSubmitting(true);
    setErrors({});
    try {
      await save({
        environmentId: workspace().environment._id,
        name: name(),
        ...(description().trim() ? { description: description() } : {}),
        includeContent: includeContent(),
      });
      toast(t("copyProjectCard.templateSaved"), {
        description: t("copyProjectCard.isOfferedUnderNewProject", { name: name() }),
      });
      setOpen(false);
    } catch (error) {
      const appError = toAppError(error);
      const byField = fieldErrorsOf(appError);
      setErrors(byField);
      if (Object.keys(byField).length === 0) {
        toast(t("copyProjectCard.couldntSaveTheTemplate"), { description: appError.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormDrawer
      trigger={t("copyProjectCard.saveAsTemplate")}
      triggerVariant="outline"
      title={t("copyProjectCard.saveAsTemplate")}
      description={t("copyProjectCard.keepsAsAStartingPointFor", {
        name: workspace().project.name,
        displayName: workspace().environment.displayName,
      })}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          setName(workspace().project.name);
          setDescription("");
          setIncludeContent(false);
          setErrors({});
        }
        setOpen(next);
      }}
      onSubmit={() => void submit()}
      submitLabel={t("copyProjectCard.saveTemplate")}
      submitting={submitting()}
    >
      <TextField
        label={t("common.name")}
        value={name()}
        error={errors().name}
        onValueChange={setName}
      />
      <TextAreaField
        label={t("common.description")}
        description={t("copyProjectCard.shownOnTheTemplatesTile")}
        value={description()}
        onValueChange={setDescription}
      />
      <SwitchField
        label={t("common.includeSampleContent")}
        description={t("copyProjectCard.upTo200EntriesAndTheir")}
        checked={includeContent()}
        onCheckedChange={setIncludeContent}
      />
    </FormDrawer>
  );
}
