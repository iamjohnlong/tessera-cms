import { useNavigate } from "@tanstack/solid-router";
import { useConvexMutation } from "@tessera/convex-solid";
import { slugify } from "@tessera/core";
import { Button, Card, FormDrawer, Icon, SwitchField, TextAreaField, TextField } from "@tessera/ui";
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
        title="Copy this project"
        description="Start another project from this one: a clone copies everything you pick now; a template is kept for the New project sheet."
        flush
      >
        <div class="divide-y divide-line">
          <Show when={canClone()}>
            <div class="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div class="flex min-w-0 flex-col gap-0.5">
                <p class="text-sm font-medium">Clone project</p>
                <p class="text-[0.8125rem] text-muted">
                  Every environment's schema and settings, roles, and optionally content and assets.
                  Webhooks come along switched off; members and API tokens don't.
                </p>
              </div>
              <CloneProjectDrawer />
            </div>
          </Show>
          <Show when={canSaveTemplate()}>
            <div class="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
              <div class="flex min-w-0 flex-col gap-0.5">
                <p class="text-sm font-medium">Save as template</p>
                <p class="text-[0.8125rem] text-muted">
                  {workspace().environment.displayName}'s schema, locales, stages, brand kit and
                  workflows, and optionally its entries as sample content.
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
    const base = `${workspace().project.name} copy`;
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
      toast("Clone started", { description: `${name()} is being copied.` });
    } catch (error) {
      const appError = toAppError(error);
      const byField = fieldErrorsOf(appError);
      setErrors(appError.code === "CONFLICT" ? { slug: appError.message } : byField);
      if (appError.code !== "CONFLICT" && Object.keys(byField).length === 0) {
        toast("Couldn't clone the project", { description: appError.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Drawer
      side="right"
      open={open()}
      onOpenChange={(next) => {
        if (next) reset();
        setOpen(next);
      }}
    >
      <DrawerTrigger>
        <Icon name="copy" class="size-4" />
        Clone project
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
              Clone {workspace().project.name}
            </DrawerTitle>
            <DrawerDescription class="text-[0.8125rem] text-muted">
              A new project with this one's environments, schema, settings and roles. You'll be its
              only member.
            </DrawerDescription>
          </header>
          <div class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-6 py-5">
            <Show
              when={started()}
              fallback={
                <>
                  <TextField
                    label="Name"
                    value={name()}
                    error={errors().name}
                    onValueChange={(value) => {
                      setName(value);
                      if (!slugEdited()) setSlug(slugify(value));
                    }}
                  />
                  <TextField
                    label="Slug"
                    description="Used in URLs and the API endpoint."
                    value={slug()}
                    error={errors().slug}
                    onValueChange={(value) => {
                      setSlugEdited(true);
                      setSlug(value);
                    }}
                  />
                  <SwitchField
                    label="Include content and assets"
                    description="Entries in every stage, their documents and assets (files are shared, not copied). Copied in the background."
                    checked={includeContent()}
                    onCheckedChange={setIncludeContent}
                  />
                  <Show when={includeContent()}>
                    <SwitchField
                      label="Include version history"
                      description="Every entry's published versions."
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
            <DrawerClose>{started() ? "Close" : "Cancel"}</DrawerClose>
            <Show
              when={started()}
              fallback={
                <Button type="submit" variant="solid" disabled={submitting()}>
                  Clone project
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
                  Open {name()}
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
      toast("Template saved", { description: `${name()} is offered under New project.` });
      setOpen(false);
    } catch (error) {
      const appError = toAppError(error);
      const byField = fieldErrorsOf(appError);
      setErrors(byField);
      if (Object.keys(byField).length === 0) {
        toast("Couldn't save the template", { description: appError.message });
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <FormDrawer
      trigger="Save as template"
      triggerVariant="outline"
      title="Save as template"
      description={`Keeps ${workspace().project.name} / ${workspace().environment.displayName} as a starting point for new projects on this instance.`}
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
      submitLabel="Save template"
      submitting={submitting()}
    >
      <TextField label="Name" value={name()} error={errors().name} onValueChange={setName} />
      <TextAreaField
        label="Description"
        description="Shown on the template's tile."
        value={description()}
        onValueChange={setDescription}
      />
      <SwitchField
        label="Include sample content"
        description="Up to 200 entries and their taxonomy terms, as you can read them. Assets aren't included."
        checked={includeContent()}
        onCheckedChange={setIncludeContent}
      />
    </FormDrawer>
  );
}
