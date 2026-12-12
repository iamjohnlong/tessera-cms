import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import type { ModelDef } from "@tessera-cms/core";
import { Button, Icon, Skeleton, TextAreaField, TextField } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/** The dialogs the entry menu's copy actions open. */
export type EntryCopyDialog = "copy" | "template";

/**
 * The entry menu's items for copies: Duplicate (opens the new draft), Copy to… another
 * environment or project, and Save as template…. The dialogs live outside the menu in
 * `EntryCopyDialogs`, opened through `onOpenDialog`.
 */
export function EntryCopyMenuItems(props: {
  entryId: Id<"entries">;
  model: ModelDef;
  disabled: boolean;
  onOpenDialog: (dialog: EntryCopyDialog) => void;
}) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const duplicate = useConvexMutation(api.entryCopies.duplicate);
  const canCreate = () =>
    workspace().permissions.some((permission) => permission === "content:create");

  const onDuplicate = async () => {
    try {
      const entryId = await duplicate({ entryId: props.entryId });
      toast(t("entryCopyActions.entryDuplicated"), {
        description: t("entryCopyActions.youreEditingTheCopyNow"),
      });
      await navigate({
        to: "/projects/$slug/content/$modelApiId/$entryId",
        params: { slug: workspace().project.slug, modelApiId: props.model.apiId, entryId },
        search: { env: workspace().environment.apiId },
      });
    } catch (error) {
      toast(t("entryCopyActions.couldntDuplicate"), { description: toAppError(error).message });
    }
  };

  return (
    <Show when={canCreate()}>
      <Show when={props.model.kind !== "singleton"}>
        <MenuItem disabled={props.disabled} onSelect={() => void onDuplicate()}>
          <MenuItemIcon>
            <Icon name="copy" />
          </MenuItemIcon>
          {t("common.duplicate")}
        </MenuItem>
      </Show>
      <MenuItem disabled={props.disabled} onSelect={() => props.onOpenDialog("copy")}>
        <MenuItemIcon>
          <Icon name="send" />
        </MenuItemIcon>
        {t("entryCopyActions.copyTo")}
      </MenuItem>
      <MenuItem disabled={props.disabled} onSelect={() => props.onOpenDialog("template")}>
        <MenuItemIcon>
          <Icon name="layers" />
        </MenuItemIcon>
        {t("entryCopyActions.saveAsTemplate")}
      </MenuItem>
    </Show>
  );
}

/** The Copy to… and Save as template… dialogs; `dialog` says which is open. */
export function EntryCopyDialogs(props: {
  entryId: Id<"entries">;
  model: ModelDef;
  locale: string;
  title: string;
  dialog: EntryCopyDialog | null;
  onClose: () => void;
}) {
  return (
    <>
      <Dialog open={props.dialog === "copy"} onOpenChange={(open) => !open && props.onClose()}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-lg gap-0 p-0">
          <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
            <DialogTitle class="text-base font-semibold">
              {t("entryCopyActions.copyToAnotherEnvironmentOrProject")}
            </DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              {t("entryCopyActions.createsADraftOfThereMatching", { title: props.title })}
            </DialogDescription>
          </header>
          <Show when={props.dialog === "copy"}>
            <Loading fallback={<Skeleton class="mx-5 mb-5 h-32" />}>
              <CopyToChoice {...props} />
            </Loading>
          </Show>
        </DialogContent>
      </Dialog>
      <Dialog open={props.dialog === "template"} onOpenChange={(open) => !open && props.onClose()}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-md gap-0 p-0">
          <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
            <DialogTitle class="text-base font-semibold">
              {t("entryCopyActions.saveAsTemplate2")}
            </DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              {t("entryCopyActions.savesThisEntrysDraftForEveryone", {
                locale: props.locale,
                displayName: props.model.displayName,
              })}
            </DialogDescription>
          </header>
          <Show when={props.dialog === "template"}>
            <TemplateForm {...props} />
          </Show>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** Where to copy to, then what was copied; created when the dialog opens. */
function CopyToChoice(props: { entryId: Id<"entries">; model: ModelDef; onClose: () => void }) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const copyTo = useConvexMutation(api.entryCopies.copyTo);
  const targets = useQuery(() =>
    convexQuery(api.entryCopies.targets, {
      environmentId: workspace().environment._id,
      modelApiId: props.model.apiId,
    }),
  );
  const [chosen, setChosen] = createSignal<Id<"environments"> | null>(null);
  const [busy, setBusy] = createSignal(false);
  const [result, setResult] = createSignal<{ entryId: Id<"entries">; notes: string[] } | null>(
    null,
  );
  const target = () => targets.data.find((row) => row.environmentId === chosen());

  const copy = async () => {
    const environmentId = chosen();
    if (!environmentId) return;
    setBusy(true);
    try {
      setResult(await copyTo({ entryId: props.entryId, targetEnvironmentId: environmentId }));
    } catch (error) {
      toast(t("entryCopyActions.couldntCopy"), { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Show
      when={result()}
      fallback={
        <>
          <Show
            when={targets.data.length > 0}
            fallback={
              <p class="m-0 px-5 pb-5 text-sm text-muted">
                {t("entryCopyActions.theresNoOtherEnvironmentOrProject")}
              </p>
            }
          >
            <ul
              class="m-0 flex max-h-80 list-none flex-col divide-y divide-line overflow-y-auto border-y border-line p-0"
              aria-label={t("entryCopyActions.targets")}
            >
              <For each={targets.data}>
                {(row) => (
                  <li>
                    <button
                      type="button"
                      disabled={!row.hasModel}
                      aria-pressed={chosen() === row.environmentId ? "true" : "false"}
                      class="flex w-full items-center gap-3 px-5 py-2.5 text-start transition-colors hover:bg-canvas disabled:cursor-not-allowed disabled:opacity-50 aria-pressed:bg-brand-soft"
                      onClick={() => setChosen(row.environmentId)}
                    >
                      <Icon
                        name={row.sameProject ? "gitBranch" : "box"}
                        class="size-4 shrink-0 text-muted"
                      />
                      <span class="flex min-w-0 flex-1 flex-col">
                        <span class="truncate text-sm font-medium">
                          {row.sameProject ? row.environmentName : row.projectName}
                        </span>
                        <span class="truncate text-xs text-muted">
                          {row.sameProject
                            ? t("entryCopyActions.environmentOfThisProject")
                            : t("entryCopyActions.environment", {
                                environmentName: row.environmentName,
                              })}
                          {row.hasModel
                            ? ""
                            : t("entryCopyActions.hasNoModel", { apiId: props.model.apiId })}
                        </span>
                      </span>
                      <Show when={chosen() === row.environmentId}>
                        <Icon name="check" class="size-4 text-brand" />
                      </Show>
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </Show>
          <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
            <DialogClose>{t("common.cancel")}</DialogClose>
            <Button variant="solid" disabled={busy() || !target()} onClick={() => void copy()}>
              {t("entryCopyActions.copyEntry")}
            </Button>
          </footer>
        </>
      }
    >
      {(done) => (
        <>
          <div class="flex flex-col gap-3 border-t border-line px-5 py-4">
            <p class="m-0 flex items-center gap-2 text-sm font-medium">
              <Icon name="circleCheck" class="size-4 text-emerald-600 dark:text-emerald-400" />
              {t("entryCopyActions.copiedTo", {
                projectName: target()?.projectName,
                environmentName: target()?.environmentName,
              })}
            </p>
            <Show
              when={done().notes.length > 0}
              fallback={
                <p class="m-0 text-xs text-muted">{t("entryCopyActions.everyValueWasCopied")}</p>
              }
            >
              <p class="m-0 text-xs text-muted">{t("entryCopyActions.leftOut")}</p>
              <ul class="m-0 flex list-disc flex-col gap-1 ps-5 text-xs text-muted">
                <For each={done().notes}>{(note) => <li>{note}</li>}</For>
              </ul>
            </Show>
          </div>
          <footer class="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
            <DialogClose>{t("common.close")}</DialogClose>
            <Button
              variant="solid"
              onClick={() => {
                const where = target();
                if (!where) return;
                props.onClose();
                void navigate({
                  to: "/projects/$slug/content/$modelApiId/$entryId",
                  params: {
                    slug: where.projectSlug,
                    modelApiId: props.model.apiId,
                    entryId: done().entryId,
                  },
                  search: { env: where.environmentApiId },
                });
              }}
            >
              {t("entryCopyActions.openTheCopy")}
              <Icon name="arrowRight" class="size-4" />
            </Button>
          </footer>
        </>
      )}
    </Show>
  );
}

/** The template's name and description; created when the dialog opens. */
function TemplateForm(props: {
  entryId: Id<"entries">;
  locale: string;
  title: string;
  onClose: () => void;
}) {
  const save = useConvexMutation(api.entryTemplates.save);
  const [name, setName] = createSignal(props.title === "Untitled" ? "" : props.title);
  const [description, setDescription] = createSignal("");
  const [error, setError] = createSignal<string | undefined>(undefined);
  const [busy, setBusy] = createSignal(false);
  const submit = async () => {
    setBusy(true);
    try {
      await save({
        entryId: props.entryId,
        locale: props.locale,
        name: name(),
        ...(description().trim() ? { description: description() } : {}),
      });
      toast(t("entryCopyActions.templateSaved"), {
        description: t("entryCopyActions.pickItFromNewEntrysMenu", { name: name() }),
      });
      props.onClose();
    } catch (failure) {
      const appError = toAppError(failure);
      setError(fieldErrorsOf(appError).name ?? appError.message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <form
      class="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div class="flex flex-col gap-4 px-5 pb-5">
        <TextField
          label={t("common.name")}
          value={name()}
          onValueChange={setName}
          error={error()}
        />
        <TextAreaField
          label={t("common.description")}
          description={t("entryCopyActions.optionalWhenToUseIt")}
          rows={2}
          value={description()}
          onValueChange={setDescription}
        />
      </div>
      <footer class="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Button type="submit" variant="solid" disabled={busy() || !name().trim()}>
          {t("entryCopyActions.saveTemplate")}
        </Button>
      </footer>
    </form>
  );
}
