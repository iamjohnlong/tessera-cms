import { Button, Icon } from "@tessera-cms/ui";
import { Menu, MenuContent, MenuTrigger } from "@ui-sdk/solid/menu";
import { For, Show } from "solid-js";
import { t } from "~/i18n";
import { StageMenuItems, usePublishableStages } from "./EntryStages";

type StageAction =
  | { type: "publish"; toStage?: string }
  | { type: "unpublish"; fromStage?: string };

/** The bulk bar's two stage actions: each turns a stage into the action it runs there. */
const ACTIONS = [
  {
    get label() {
      return t("common.publish");
    },
    get verb() {
      return t("common.publishTo");
    },
    action: (stage?: string): StageAction =>
      stage ? { type: "publish", toStage: stage } : { type: "publish" },
  },
  {
    get label() {
      return t("common.unpublish");
    },
    get verb() {
      return t("bulkStageActions.unpublishFrom");
    },
    action: (stage?: string): StageAction =>
      stage ? { type: "unpublish", fromStage: stage } : { type: "unpublish" },
  },
];

/**
 * The bulk bar's Publish and Unpublish. When the person may publish only to Published they act
 * there directly; otherwise each opens a menu of the stages they may publish to. Nothing shows
 * when they may publish nowhere.
 */
export function BulkStageActions(props: {
  disabled: boolean;
  onRun: (action: StageAction) => void;
}) {
  const stages = usePublishableStages();
  // Until the stages are known, the plain buttons: what most people get.
  const onlyPublished = () => {
    const known = stages();
    return known === undefined || (known.length === 1 && known[0]?.apiId === "PUBLISHED");
  };
  return (
    <Show
      when={!onlyPublished()}
      fallback={
        <For each={ACTIONS}>
          {(entry) => (
            <Button
              variant="ghost"
              size="sm"
              disabled={props.disabled}
              onClick={() => props.onRun(entry.action())}
            >
              {entry.label}
            </Button>
          )}
        </For>
      }
    >
      <Show when={(stages() ?? []).length > 0}>
        <For each={ACTIONS}>
          {(entry) => (
            <Menu>
              <MenuTrigger data-variant="ghost" data-size="sm" disabled={props.disabled}>
                {entry.label}
                <Icon name="chevronDown" class="size-3 text-muted" />
              </MenuTrigger>
              <MenuContent align="center" class="min-w-48">
                <StageMenuItems
                  stages={stages() ?? []}
                  verb={entry.verb}
                  separator={false}
                  disabled={props.disabled}
                  onSelect={(stage) => props.onRun(entry.action(stage))}
                />
              </MenuContent>
            </Menu>
          )}
        </For>
      </Show>
    </Show>
  );
}
