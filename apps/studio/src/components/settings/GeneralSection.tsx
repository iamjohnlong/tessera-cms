import { useNavigate } from "@tanstack/solid-router";
import { useConvexMutation } from "@tessera-cms/convex-solid";
import { Card, TextField } from "@tessera-cms/ui";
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
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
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
      title={t("generalSection.general")}
      description={t("generalSection.theProjectsIdentityAndItsEnvironments")}
    >
      <Card title={t("common.project")} flush>
        <dl class="m-0 divide-y divide-line">
          <DetailRow label={t("common.name")}>
            <span class="min-w-0 truncate font-medium" title={project().name}>
              {project().name}
            </span>
          </DetailRow>
          <DetailRow label={t("common.slug")}>
            <Mono class="min-w-0 truncate" title={project().slug}>
              {project().slug}
            </Mono>
            <CopyButton
              value={project().slug}
              label={t("generalSection.copyTheProjectSlug")}
              copied={t("generalSection.slugCopied")}
            />
          </DetailRow>
          <Show when={project().description}>
            {(description) => (
              <DetailRow label={t("common.description")}>
                <span class="text-muted">{description()}</span>
              </DetailRow>
            )}
          </Show>
          <DetailRow label={t("generalSection.projectId")}>
            <Mono class="min-w-0 truncate" title={project()._id}>
              {project()._id}
            </Mono>
            <CopyButton
              value={project()._id}
              label={t("generalSection.copyTheProjectId")}
              copied={t("generalSection.idCopied")}
            />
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
          {t("generalSection.dangerZone")}
        </h3>
      </div>
      <div class="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div class="flex min-w-0 flex-col gap-0.5">
          <p class="text-sm font-medium">{t("generalSection.deleteThisProject")}</p>
          <p class="text-[0.8125rem] text-muted">
            {t("generalSection.removesItsSchemaContentVersionsAnd")}
          </p>
        </div>
        <AlertDialog
          pendingAnnouncement={t("generalSection.deletingProject")}
          onOpenChange={(open, details) => {
            if (open) setConfirmSlug("");
            if (!open && details.reason === "action") void navigate({ to: "/projects" });
          }}
        >
          <AlertDialogTrigger data-variant="destructive">
            {t("generalSection.deleteProject")}
          </AlertDialogTrigger>
          <AlertDialogBackdrop />
          <AlertDialogContent class="w-full max-w-md">
            <div class="flex flex-col gap-4">
              <div class="flex flex-col gap-1.5">
                <AlertDialogTitle class="text-base font-semibold">
                  {t("generalSection.delete", { name: project().name })}
                </AlertDialogTitle>
                <AlertDialogDescription class="text-[0.8125rem] text-muted">
                  <Trans
                    message="generalSection.thisCantBeUndoneTypeTo"
                    values={{ slug: project().slug }}
                    tags={{
                      span: (children) => <span class="font-mono text-ink">{children}</span>,
                    }}
                  />
                </AlertDialogDescription>
              </div>
              <TextField
                label={t("generalSection.projectSlug")}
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
                    toast(t("generalSection.projectDeleted"), { description: project().name });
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
                      <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
                      <button {...props}>
                        {state.pending
                          ? t("generalSection.deleting")
                          : t("generalSection.deleteProject")}
                      </button>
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
