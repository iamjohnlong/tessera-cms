import { For } from "solid-js";
import { t } from "~/i18n";
import { useWorkspace } from "~/lib/workspace";

/** The stages every environment has; the rest are custom (QA, Staging, …). */
export const SYSTEM_STAGES: Record<string, true> = { DRAFT: true, PUBLISHED: true };

/** A stage's color as a small round dot. */
export function StageDot(props: { color: string; class?: string }) {
  return (
    <span
      aria-hidden="true"
      class={`inline-block shrink-0 rounded-full ring-1 ring-black/10 ring-inset dark:ring-white/15 ${props.class ?? "size-2"}`}
      style={{ "background-color": props.color }}
    />
  );
}

/** A stage's name with its color dot, as a compact pill. */
export function StageBadge(props: { apiId: string }) {
  const workspace = useWorkspace();
  const stage = () => workspace().environment.stages.find((s) => s.apiId === props.apiId);
  return (
    <span
      title={t("stageParts.in", { displayName: stage()?.displayName ?? props.apiId })}
      class="inline-flex shrink-0 items-center gap-1.5 rounded-full border border-line bg-surface px-2 py-0.5 text-xs font-medium text-ink"
    >
      <StageDot color={stage()?.color ?? "#71717a"} class="size-1.5" />
      {stage()?.displayName ?? props.apiId}
    </span>
  );
}

/** Badges for the custom stages among `stages`, in the environment's order. */
export function CustomStageBadges(props: { stages: readonly string[] }) {
  const workspace = useWorkspace();
  return (
    <For
      each={workspace().environment.stages.filter(
        (stage) => !SYSTEM_STAGES[stage.apiId] && props.stages.includes(stage.apiId),
      )}
    >
      {(stage) => <StageBadge apiId={stage.apiId} />}
    </For>
  );
}
