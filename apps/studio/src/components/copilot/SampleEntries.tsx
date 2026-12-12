import { Link } from "@tanstack/solid-router";
import { useConvexMutation } from "@tessera-cms/convex-solid";
import { Button, Icon } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

interface Created {
  id: Id<"entries">;
  title: string | null;
}

/**
 * AI-01: the draft sample entries the Copilot made (`generateSampleEntries`), for the person to
 * review: open each, or discard them all (they go to the trash).
 */
export function SampleEntries(props: { model: string; output: Record<string, unknown> }) {
  const workspace = useWorkspace();
  const remove = useConvexMutation(api.entries.bulk);
  const [discarded, setDiscarded] = createSignal(false);
  const created = (): Created[] =>
    Array.isArray(props.output.created) ? (props.output.created as Created[]) : [];
  const failed = () => (Array.isArray(props.output.failed) ? props.output.failed.length : 0);
  const discard = async () => {
    try {
      await remove({ entryIds: created().map((entry) => entry.id), action: { type: "delete" } });
      setDiscarded(true);
      toast(t("sampleEntries.samplesDiscarded"), {
        description: t("sampleEntries.theyreInTheTrash"),
      });
    } catch (error) {
      toast(t("sampleEntries.couldntDiscardThem"), { description: toAppError(error).message });
    }
  };
  return (
    <div class="flex w-full flex-col overflow-hidden rounded-xl border border-line bg-surface shadow-xs">
      <div class="flex items-start gap-2.5 border-b border-line bg-canvas/60 px-3 py-2.5">
        <span class="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-brand-soft text-brand">
          <Icon name="fileText" class="size-3.5" />
        </span>
        <div class="flex min-w-0 flex-1 flex-col">
          <p class="text-[0.8125rem] font-medium">
            {t("sampleEntries.sampleOf", { count: created().length, model: props.model })}
          </p>
          <p class="text-xs text-muted">
            {discarded()
              ? t("sampleEntries.discarded")
              : t("sampleEntries.reviewThemBeforePublishing", {
                  value: failed() > 0 ? t("sampleEntries.couldntBeMade", { failed: failed() }) : "",
                })}
          </p>
        </div>
      </div>
      <Show when={!discarded() && created().length > 0}>
        <ul class="flex flex-col py-1">
          <For each={created()}>
            {(entry) => (
              <li>
                <Link
                  to="/projects/$slug/content/$modelApiId/$entryId"
                  params={{
                    slug: workspace().project.slug,
                    modelApiId: props.model,
                    entryId: entry.id,
                  }}
                  search={{ env: workspace().environment.apiId }}
                  class="flex items-center justify-between px-3 py-1.5 text-xs hover:bg-canvas"
                >
                  <span class="truncate">{entry.title ?? entry.id}</span>
                  <Icon name="arrowRight" class="size-3.5 text-muted" />
                </Link>
              </li>
            )}
          </For>
        </ul>
        <div class="flex justify-end border-t border-line px-3 py-2">
          <Button size="sm" variant="ghost" data-agent-confirm="" onClick={() => void discard()}>
            {t("sampleEntries.discardSamples")}
          </Button>
        </div>
      </Show>
    </div>
  );
}
