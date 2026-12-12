import { useQuery } from "@tanstack/solid-query";
import { useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, EmptyState, Icon, SelectField, Skeleton } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { FormError } from "../settings/parts";
import type { EnvironmentRow } from "./EnvironmentsCard";
import { Sheet } from "./Sheet";

/** How a change line reads: `+` adds, `~` changes, `-` deletes (core `describeOp`). */
const LINE_TONES: Record<string, { icon: "plus" | "pencil" | "trash"; class: string }> = {
  "+": { icon: "plus", class: "text-emerald-600 dark:text-emerald-400" },
  "~": { icon: "pencil", class: "text-amber-600 dark:text-amber-400" },
  "-": { icon: "trash", class: "text-red-600 dark:text-red-400" },
};

/**
 * Compares two environments' schemas (ENV-03) and proposes what makes the target match the
 * source as a draft changeset, reviewed in the target's Schema page.
 */
export function CompareSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  environments: EnvironmentRow[];
}) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const propose = useConvexMutation(api.environments.proposeDiff);
  const [fromId, setFromId] = createSignal<EnvironmentRow["_id"] | "">("");
  const [toId, setToId] = createSignal<EnvironmentRow["_id"] | "">("");
  const [error, setError] = createSignal<string | null>(null);
  const [submitting, setSubmitting] = createSignal(false);
  const options = () =>
    props.environments.map((row) => ({
      value: row._id,
      label: `${row.displayName} (${row.apiId})`,
    }));
  const from = () => props.environments.find((row) => row._id === fromId());
  const to = () => props.environments.find((row) => row._id === toId());
  /** The two environments to compare, once both are chosen and differ. */
  const pair = () => {
    const source = from();
    const target = to();
    return source && target && source._id !== target._id
      ? { from: source._id, to: target._id }
      : null;
  };

  // Opening compares the current environment with the primary one (or the next one).
  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      const current = workspace().environment._id;
      const other =
        props.environments.find((row) => row.isPrimary && row._id !== current) ??
        props.environments.find((row) => row._id !== current);
      setFromId(current);
      setToId(other?._id ?? "");
      setError(null);
    },
  );

  const onPropose = async () => {
    const source = from();
    const target = to();
    if (!source || !target) return;
    setSubmitting(true);
    try {
      const changesetId = await propose({
        fromEnvironmentId: source._id,
        toEnvironmentId: target._id,
      });
      props.onOpenChange(false);
      if (!changesetId) {
        toast(t("compareSheet.nothingToPropose"), {
          description: t("compareSheet.theSchemasAlreadyMatch"),
        });
        return;
      }
      toast(t("compareSheet.changeProposed"), {
        description: t("compareSheet.reviewItInSSchema", { displayName: target.displayName }),
      });
      void navigate({
        to: "/projects/$slug/schema",
        params: { slug: workspace().project.slug },
        search: { env: target.apiId },
      });
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet
      title={t("compareSheet.compareEnvironments")}
      description={t("compareSheet.whatTheTargetsSchemaNeedsTo")}
      open={props.open}
      onOpenChange={props.onOpenChange}
      onSubmit={() => void onPropose()}
      submitLabel={
        to()
          ? t("compareSheet.proposeTo", { displayName: to()?.displayName })
          : t("compareSheet.propose")
      }
      submitting={submitting()}
      submitDisabled={pair() === null}
      wide
    >
      <div class="grid grid-cols-[1fr_auto_1fr] items-end gap-3">
        <SelectField
          label={t("common.source")}
          options={options()}
          value={fromId()}
          onValueChange={(value) =>
            setFromId(props.environments.find((row) => row._id === value)?._id ?? "")
          }
        />
        <Icon name="arrowRight" class="mb-2.5 size-4 text-muted" />
        <SelectField
          label={t("common.target")}
          options={options()}
          value={toId()}
          onValueChange={(value) =>
            setToId(props.environments.find((row) => row._id === value)?._id ?? "")
          }
        />
      </div>
      <Show
        when={pair()}
        fallback={
          <EmptyState
            icon="columns"
            title={t("compareSheet.chooseTwoEnvironments")}
            description={t("compareSheet.pickASourceAndADifferent")}
          />
        }
      >
        {(ids) => (
          <Loading fallback={<Skeleton class="h-32 w-full" />}>
            <DiffList fromId={ids().from} toId={ids().to} />
          </Loading>
        )}
      </Show>
      <FormError message={error()} />
    </Sheet>
  );
}

function DiffList(props: { fromId: EnvironmentRow["_id"]; toId: EnvironmentRow["_id"] }) {
  const diff = useQuery(() =>
    convexQuery(api.environments.diff, {
      fromEnvironmentId: props.fromId,
      toEnvironmentId: props.toId,
    }),
  );
  return (
    <Show
      when={diff.data.changes.length > 0}
      fallback={
        <EmptyState
          icon="circleCheck"
          title={t("compareSheet.theSchemasMatch")}
          description={t("compareSheet.alreadyHasSModelsFieldsAnd", {
            to: diff.data.to,
            from: diff.data.from,
          })}
        />
      }
    >
      <section class="flex flex-col gap-3" aria-label={t("compareSheet.schemaDifferences")}>
        <div class="flex items-center gap-2 text-[0.8125rem]">
          <span class="font-medium">
            {t("compareSheet.to", { count: diff.data.changes.length, to: diff.data.to })}
          </span>
          <Show when={diff.data.destructive}>
            <Badge tone="danger">{t("compareSheet.deletesContent")}</Badge>
          </Show>
        </div>
        <ul class="m-0 flex list-none flex-col divide-y divide-line rounded-lg border border-line p-0">
          <For each={diff.data.changes}>
            {(line) => (
              <li class="flex items-start gap-2.5 px-3 py-2 text-[0.8125rem]">
                <Icon
                  name={LINE_TONES[line.charAt(0)]?.icon ?? "pencil"}
                  class={`mt-0.5 size-3.5 shrink-0 ${LINE_TONES[line.charAt(0)]?.class ?? "text-muted"}`}
                />
                <span class="min-w-0 font-mono text-xs leading-5 break-words">{line.slice(2)}</span>
              </li>
            )}
          </For>
        </ul>
      </section>
    </Show>
  );
}
