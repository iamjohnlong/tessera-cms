import { useNavigate } from "@tanstack/solid-router";
import { useConvexMutation } from "@tessera/convex-solid";
import { Card, TextField } from "@tessera/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, Show } from "solid-js";
import { AliasesCard } from "~/components/environments/AliasesCard";
import { EnvironmentsCard } from "~/components/environments/EnvironmentsCard";
import { CloneStatusCard } from "~/components/projects/CloneProgress";
import { CopyProjectCard } from "~/components/projects/CopyProjectCard";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { CopyButton, DetailRow, Mono, SettingsSection } from "./parts";

/** The project's identity, its environments, and deleting it. */
export function GeneralSection() {
  const workspace = useWorkspace();
  const project = () => workspace().project;

  return (
    <SettingsSection
      id="general"
      title="General"
      description="The project's identity and its environments. Locales, previews, tokens and webhooks belong to one environment; members and roles to the whole project."
    >
      <Card title="Project" flush>
        <dl class="m-0 divide-y divide-line">
          <DetailRow label="Name">
            <span class="min-w-0 truncate font-medium" title={project().name}>
              {project().name}
            </span>
          </DetailRow>
          <DetailRow label="Slug">
            <Mono class="min-w-0 truncate" title={project().slug}>
              {project().slug}
            </Mono>
            <CopyButton value={project().slug} label="Copy the project slug" copied="Slug copied" />
          </DetailRow>
          <Show when={project().description}>
            {(description) => (
              <DetailRow label="Description">
                <span class="text-muted">{description()}</span>
              </DetailRow>
            )}
          </Show>
          <DetailRow label="Project ID">
            <Mono class="min-w-0 truncate" title={project()._id}>
              {project()._id}
            </Mono>
            <CopyButton value={project()._id} label="Copy the project ID" copied="ID copied" />
          </DetailRow>
        </dl>
      </Card>
      {/* Project clones and saved templates (components/projects, docs/PROJECTS.md). */}
      <CloneStatusCard projectId={project()._id} />
      {/* Environments, clones, aliases and schema comparison (components/environments). */}
      <EnvironmentsCard />
      <AliasesCard />
      <CopyProjectCard />
      <Show when={workspace().permissions.includes("project:admin")}>
        <DangerZone />
      </Show>
    </SettingsSection>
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
      class="overflow-clip rounded-xl border border-red-200 bg-surface shadow-xs dark:border-red-500/30"
      aria-labelledby="danger-heading"
    >
      <div class="border-b border-red-200 px-5 py-4 dark:border-red-500/30">
        <h3
          id="danger-heading"
          class="text-[0.9375rem] font-semibold text-red-700 dark:text-red-400"
        >
          Danger zone
        </h3>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div class="flex min-w-0 flex-col gap-0.5">
          <p class="text-sm font-medium">Delete this project</p>
          <p class="text-[0.8125rem] text-muted">
            Removes its schema, content, versions and members for everyone. This can't be undone.
          </p>
        </div>
        <AlertDialog
          pendingAnnouncement="Deleting project"
          onOpenChange={(open, details) => {
            if (open) setConfirmSlug("");
            if (!open && details.reason === "action") void navigate({ to: "/projects" });
          }}
        >
          <AlertDialogTrigger data-variant="destructive">Delete project</AlertDialogTrigger>
          <AlertDialogBackdrop />
          <AlertDialogContent class="w-full max-w-md">
            <div class="flex flex-col gap-4">
              <div class="flex flex-col gap-1.5">
                <AlertDialogTitle class="text-base font-semibold">
                  Delete {project().name}?
                </AlertDialogTitle>
                <AlertDialogDescription class="text-[0.8125rem] text-muted">
                  This can't be undone. Type{" "}
                  <span class="font-mono text-ink">{project().slug}</span> to confirm.
                </AlertDialogDescription>
              </div>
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
                      <p role="alert" class="text-xs text-red-600 dark:text-red-400">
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
