import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Icon, IconButton, SwitchField } from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import { For, Loading, Show } from "solid-js";
import { type Confirmation, ConfirmDialog } from "~/components/settings/parts";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/** The tile classes the New project sheet uses for starter templates. */
const TILE =
  "group/tpl relative flex h-full cursor-pointer flex-col gap-3 rounded-xl border border-line bg-surface p-4 shadow-xs transition-[border-color,box-shadow,background-color] hover:border-zinc-300 has-[:checked]:border-brand has-[:checked]:bg-brand-soft/40 has-[:checked]:ring-1 has-[:checked]:ring-brand has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand dark:hover:border-zinc-700 dark:has-[:checked]:border-brand";

/**
 * Templates saved from projects (ORG-03, docs/PROJECTS.md), as tiles in the New project sheet's
 * template grid: picking one sets `saved:<id>`.
 */
export function SavedTemplateTiles(props: { value: string; onSelect: (id: string) => void }) {
  const templates = useQuery(() => convexQuery(api.savedTemplates.list, {}));
  const remove = useConvexMutation(api.savedTemplates.remove);
  const confirm = createConfirm<Confirmation>();

  const onRemove = async (id: string, name: string) => {
    const confirmed = await confirm({
      title: t("savedTemplates.deleteTheTemplate", { name }),
      description: t("savedTemplates.projectsMadeFromItKeepWhat"),
      action: t("savedTemplates.deleteTemplate"),
    });
    if (!confirmed) return;
    try {
      await remove({ id });
      if (props.value === id) props.onSelect("blank");
      toast(t("savedTemplates.templateDeleted"), { description: name });
    } catch (error) {
      toast(t("savedTemplates.couldntDeleteTheTemplate"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <Loading fallback={null}>
      <For each={templates.data}>
        {(template) => {
          const entryModels = () => template.models.filter((model) => model.kind !== "component");
          return (
            <div class="relative">
              <label class={TILE}>
                <input
                  type="radio"
                  name="template"
                  value={template.id}
                  class="sr-only"
                  checked={props.value === template.id}
                  onChange={() => props.onSelect(template.id)}
                />
                <span class="flex items-start gap-3 pe-7">
                  <span
                    aria-hidden="true"
                    class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted group-has-[:checked]/tpl:border-brand/30 group-has-[:checked]/tpl:bg-surface group-has-[:checked]/tpl:text-brand"
                  >
                    <Icon name="star" class="size-4" />
                  </span>
                  <span class="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span class="flex items-center gap-2 text-sm font-semibold">
                      {template.name}
                      <Badge>{t("common.saved")}</Badge>
                    </span>
                    <span class="text-[0.8125rem] leading-snug text-muted">
                      {template.description ??
                        t("savedTemplates.from", { sourceName: template.sourceName })}
                    </span>
                  </span>
                </span>
                <span class="flex flex-wrap items-center gap-1">
                  <For each={entryModels().slice(0, 5)}>
                    {(model) => (
                      <span class="inline-flex items-center rounded bg-zinc-100 px-1.5 py-px text-[11px] leading-4 font-medium text-zinc-600 dark:bg-white/6 dark:text-zinc-400">
                        {model.displayName}
                      </span>
                    )}
                  </For>
                  <span class="text-[11px] text-muted">
                    <Show when={entryModels().length > 5}>
                      {t("savedTemplates.more", { value: entryModels().length - 5 })}
                    </Show>
                    {t("savedTemplates.sample", { samples: template.samples })}
                  </span>
                </span>
              </label>
              <span class="absolute top-3 end-3">
                <IconButton
                  icon="trash"
                  label={t("savedTemplates.deleteTheTemplate2", { name: template.name })}
                  variant="ghost"
                  size="sm"
                  data-agent-confirm={t("savedTemplates.deletesASavedProjectTemplate")}
                  onClick={() => void onRemove(template.id, template.name)}
                />
              </span>
            </div>
          );
        }}
      </For>
      <ConfirmDialog controller={confirm.controller} />
    </Loading>
  );
}

/** The sample content switch for a saved template that has samples. */
export function SavedSampleSwitch(props: {
  value: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
}) {
  const templates = useQuery(() => convexQuery(api.savedTemplates.list, {}));
  return (
    <Loading fallback={null}>
      <Show when={templates.data.find((template) => template.id === props.value)}>
        {(template) => (
          <Show when={template().samples > 0}>
            <SwitchField
              label={t("common.includeSampleContent")}
              name="sampleContent"
              description={t("savedTemplates.addsTheTemplatesEntriesPublishedWhere", {
                samples: template().samples,
              })}
              checked={props.checked}
              onCheckedChange={(checked) => props.onCheckedChange(checked)}
            />
          </Show>
        )}
      </Show>
    </Loading>
  );
}
