import { Icon } from "@tessera-cms/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { For, Show } from "solid-js";
import { t } from "~/i18n";
import { useWorkspace } from "~/lib/workspace";
import { StageDot, SYSTEM_STAGES } from "./stageParts";

/** Up to this many stages show as a segmented control; more become a select. */
const SEGMENTED_MAX = 4;

/**
 * Picks the stage a list shows. With only Draft and Published it's the plain two-way switch;
 * custom stages add their color dots, and a long list turns into a compact select.
 */
export function StageSwitch(props: { value: string; onChange: (stage: string) => void }) {
  const workspace = useWorkspace();
  const stages = () => workspace().environment.stages;
  const hasCustom = () => stages().some((stage) => !SYSTEM_STAGES[stage.apiId]);
  return (
    <Show
      when={stages().length > SEGMENTED_MAX}
      fallback={
        <SegmentedControl<string>
          aria-label={t("common.stage")}
          value={props.value}
          onValueChange={(stage) => {
            if (stage) props.onChange(stage);
          }}
        >
          <SegmentedControlIndicator />
          <For each={stages()}>
            {(stage) => (
              <SegmentedControlItem value={stage.apiId} class="h-[1.625rem] gap-1.5 px-2.5">
                <Show when={hasCustom()}>
                  <StageDot color={stage.color} class="size-1.5" />
                </Show>
                {stage.displayName}
              </SegmentedControlItem>
            )}
          </For>
        </SegmentedControl>
      }
    >
      <Select<string>
        value={props.value}
        onValueChange={(value) => {
          if (typeof value === "string") props.onChange(value);
        }}
        itemToLabel={(apiId) =>
          stages().find((stage) => stage.apiId === apiId)?.displayName ?? apiId
        }
      >
        <SelectTrigger
          aria-label={t("common.stage")}
          title={t("common.stage")}
          class="min-w-0 gap-1.5 px-2.5"
        >
          <StageDot
            color={stages().find((stage) => stage.apiId === props.value)?.color ?? "#71717a"}
          />
          <SelectValue />
          <Icon name="chevronDown" class="size-3 shrink-0 text-muted" />
        </SelectTrigger>
        <SelectContent>
          <For each={stages()}>
            {(stage) => (
              <SelectItem value={stage.apiId}>
                <span class="inline-flex items-center gap-2">
                  <StageDot color={stage.color} />
                  {stage.displayName}
                </span>
              </SelectItem>
            )}
          </For>
        </SelectContent>
      </Select>
    </Show>
  );
}
