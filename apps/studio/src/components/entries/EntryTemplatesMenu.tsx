import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import type { ModelDef } from "@tessera-cms/core";
import { EmptyState, Icon, IconButton, RelativeTime, Skeleton } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import {
  Menu,
  MenuContent,
  MenuGroup,
  MenuGroupLabel,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Next to New entry: a menu of the model's entry templates, each creating a draft from it and
 * opening it, and "Manage templates…" to delete them. Templates are saved from an entry's menu.
 */
export function EntryTemplatesMenu(props: { model: ModelDef; locale: string }) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const createFrom = useConvexMutation(api.entryTemplates.createEntryFrom);
  const [manageOpen, setManageOpen] = createSignal(false);
  const templates = useQuery(() =>
    convexQuery(api.entryTemplates.list, {
      environmentId: workspace().environment._id,
      modelApiId: props.model.apiId,
    }),
  );

  const startFrom = async (templateId: Id<"entryTemplates">, name: string) => {
    try {
      const { entryId, notes } = await createFrom({
        templateId,
        environmentId: workspace().environment._id,
        locale: props.locale,
      });
      toast(
        t("entryTemplatesMenu.newEntryFrom", { name }),
        notes[0] ? { description: notes.join("; ") } : undefined,
      );
      await navigate({
        to: "/projects/$slug/content/$modelApiId/$entryId",
        params: { slug: workspace().project.slug, modelApiId: props.model.apiId, entryId },
        search: { env: workspace().environment.apiId, locale: props.locale },
      });
    } catch (error) {
      toast(t("entryTemplatesMenu.couldntCreateTheEntry"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <>
      <Menu>
        <MenuTrigger
          data-icon-only=""
          aria-label={t("entryTemplatesMenu.newEntryFromATemplate")}
          title={t("entryTemplatesMenu.newEntryFromATemplate")}
        >
          <Icon name="layers" />
        </MenuTrigger>
        <MenuContent align="end" class="min-w-64">
          <MenuGroup>
            <MenuGroupLabel>{t("entryTemplatesMenu.newFromTemplate")}</MenuGroupLabel>
            <Loading fallback={<Skeleton class="m-1 h-7" />}>
              <For
                each={templates.data}
                fallback={
                  <MenuItem disabled>{t("entryTemplatesMenu.noTemplatesYetSaveOneFrom")}</MenuItem>
                }
              >
                {(template) => (
                  <MenuItem onSelect={() => void startFrom(template._id, template.name)}>
                    <MenuItemIcon>
                      <Icon name="fileText" />
                    </MenuItemIcon>
                    <span class="flex min-w-0 flex-col">
                      <span class="truncate">{template.name}</span>
                      <Show when={template.description}>
                        <span class="truncate text-xs text-muted">{template.description}</span>
                      </Show>
                    </span>
                  </MenuItem>
                )}
              </For>
            </Loading>
          </MenuGroup>
          <MenuSeparator />
          <MenuItem onSelect={() => setManageOpen(true)}>
            <MenuItemIcon>
              <Icon name="settings" />
            </MenuItemIcon>
            {t("entryTemplatesMenu.manageTemplates")}
          </MenuItem>
        </MenuContent>
      </Menu>
      <Dialog open={manageOpen()} onOpenChange={setManageOpen}>
        <DialogBackdrop />
        <DialogContent class="w-full max-w-lg gap-0 p-0">
          <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
            <DialogTitle class="text-base font-semibold">
              {t("entryTemplatesMenu.templates", { displayName: props.model.displayName })}
            </DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              {t("entryTemplatesMenu.sharedWithEveryoneInTheProject")}
            </DialogDescription>
          </header>
          <Loading fallback={<Skeleton class="mx-5 mb-5 h-24" />}>
            <TemplateList templates={templates.data} />
          </Loading>
          <footer class="flex justify-end border-t border-line px-5 py-3.5">
            <DialogClose>{t("common.done")}</DialogClose>
          </footer>
        </DialogContent>
      </Dialog>
    </>
  );
}

function TemplateList(props: {
  templates: {
    _id: Id<"entryTemplates">;
    name: string;
    description: string | null;
    createdAt: number;
    createdBy: string | null;
  }[];
}) {
  const remove = useConvexMutation(api.entryTemplates.remove);
  const onRemove = async (templateId: Id<"entryTemplates">, name: string) => {
    try {
      await remove({ templateId });
      toast(t("entryTemplatesMenu.deletedTemplate", { name }));
    } catch (error) {
      toast(t("entryTemplatesMenu.couldntDeleteTheTemplate"), {
        description: toAppError(error).message,
      });
    }
  };
  return (
    <Show
      when={props.templates.length > 0}
      fallback={
        <div class="border-t border-line">
          <EmptyState icon="layers" title={t("entryTemplatesMenu.noTemplatesYet")} />
        </div>
      }
    >
      <ul class="m-0 flex list-none flex-col divide-y divide-line border-t border-line p-0">
        <For each={props.templates}>
          {(template) => (
            <li class="group/row flex items-center gap-3 px-5 py-3">
              <Icon name="fileText" class="size-4 shrink-0 text-muted" />
              <div class="flex min-w-0 flex-1 flex-col">
                <span class="truncate text-sm font-medium">{template.name}</span>
                <span class="truncate text-xs text-muted">
                  {template.description ? `${template.description} · ` : ""}
                  {template.createdBy ?? t("common.unknownUser")} ·{" "}
                  <RelativeTime time={template.createdAt} />
                </span>
              </div>
              <IconButton
                icon="trash"
                variant="ghost"
                size="sm"
                label={t("entryTemplatesMenu.deleteTemplate", { name: template.name })}
                data-agent-confirm={t("entryTemplatesMenu.deletesThisTemplateForEveryoneIn")}
                onClick={() => void onRemove(template._id, template.name)}
              />
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
}
