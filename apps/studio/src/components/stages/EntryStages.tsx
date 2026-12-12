import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { IconButton } from "@tessera-cms/ui";
import { MenuItem, MenuItemIcon, MenuSeparator } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import { type Accessor, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace, type Workspace } from "~/lib/workspace";
import { StageDot, SYSTEM_STAGES } from "./stageParts";

export type Stage = Workspace["environment"]["stages"][number];

/**
 * The stages (other than Draft) the caller may publish to, in the environment's order; undefined
 * until known. Read through `isSuccess`, so it never suspends the component reading it.
 */
export function usePublishableStages(): Accessor<Stage[] | undefined> {
  const workspace = useWorkspace();
  const publishable = useQuery(() =>
    convexQuery(api.stages.publishable, { environmentId: workspace().environment._id }),
  );
  return () => {
    if (!publishable.isSuccess) return undefined;
    const allowed = publishable.data;
    return workspace().environment.stages.filter((stage) => allowed.includes(stage.apiId));
  };
}

/**
 * Menu items `<verb> <stage>` (e.g. "Publish to QA"), one per stage of `stages`; `onSelect` gets
 * the stage's apiId.
 */
export function StageMenuItems(props: {
  stages: Stage[];
  verb: string;
  /** Starts with a separator, after other items. */
  separator: boolean;
  disabled: boolean;
  onSelect: (stage: string) => void;
}) {
  return (
    <Show when={props.stages.length > 0}>
      <Show when={props.separator}>
        <MenuSeparator />
      </Show>
      <For each={props.stages}>
        {(stage) => (
          <MenuItem disabled={props.disabled} onSelect={() => props.onSelect(stage.apiId)}>
            <MenuItemIcon>
              <span class="flex size-4 items-center justify-center">
                <StageDot color={stage.color} />
              </span>
            </MenuItemIcon>
            {props.verb} {stage.displayName}
          </MenuItem>
        )}
      </For>
    </Show>
  );
}

/**
 * The entry's presence in each custom stage, for the Details card (as `<dt>`/`<dd>`): which
 * stages hold it, and taking it out of one the caller may publish to.
 */
export function EntryStageRows(props: { entryId: Id<"entries">; documentInStages: string[] }) {
  const workspace = useWorkspace();
  return (
    <Show when={workspace().environment.stages.some((stage) => !SYSTEM_STAGES[stage.apiId])}>
      <dt class="self-start pt-0.5 text-muted">{t("common.stages")}</dt>
      <dd class="m-0 min-w-0">
        <Loading fallback={null}>
          <StageList entryId={props.entryId} documentInStages={props.documentInStages} />
        </Loading>
      </dd>
    </Show>
  );
}

function StageList(props: { entryId: Id<"entries">; documentInStages: string[] }) {
  const workspace = useWorkspace();
  const publishable = useQuery(() =>
    convexQuery(api.stages.publishable, { environmentId: workspace().environment._id }),
  );
  const unpublish = useConvexMutation(api.entries.unpublish);
  const remove = async (stage: { apiId: string; displayName: string }) => {
    try {
      await unpublish({ entryId: props.entryId, fromStage: stage.apiId });
      toast(t("entryStages.removedFrom", { displayName: stage.displayName }));
    } catch (error) {
      toast(t("entryStages.couldntRemoveItFrom", { displayName: stage.displayName }), {
        description: toAppError(error).message,
      });
    }
  };
  return (
    <ul class="m-0 flex list-none flex-col gap-1 p-0">
      <For each={workspace().environment.stages.filter((stage) => !SYSTEM_STAGES[stage.apiId])}>
        {(stage) => {
          const present = () => props.documentInStages.includes(stage.apiId);
          return (
            <li class="flex h-6 items-center gap-2">
              <StageDot color={stage.color} class={present() ? "size-2" : "size-2 opacity-40"} />
              <span class={`min-w-0 flex-1 truncate ${present() ? "text-ink" : "text-muted"}`}>
                {stage.displayName}
              </span>
              <span class="text-xs text-muted">
                {present() ? t("entryStages.inStage") : t("entryStages.notInStage")}
              </span>
              <Show when={present() && publishable.data.includes(stage.apiId)}>
                <IconButton
                  icon="x"
                  variant="ghost"
                  size="sm"
                  class="size-6"
                  label={t("entryStages.removeFrom", { displayName: stage.displayName })}
                  onClick={() => void remove(stage)}
                />
              </Show>
            </li>
          );
        }}
      </For>
    </ul>
  );
}
