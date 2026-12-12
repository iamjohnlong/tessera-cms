import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { applyOps, describeOp, SchemaError, type SchemaSnapshot } from "@tessera-cms/core";
import { Badge, Button, Icon } from "@tessera-cms/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { For, Loading, Show, snapshot as unwrap } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

type Changeset = FunctionReturnType<typeof api.changesets.list>[number];

const SOURCE_LABELS = {
  get agent() {
    return t("proposedChanges.anAgent");
  },
  code: "code",
  get ui() {
    return t("proposedChanges.theStudio");
  },
  get environment() {
    return t("proposedChanges.anotherEnvironment");
  },
} as const;

/** The schema after `changeset`, or null when it no longer applies to the current schema. */
function afterOf(snapshot: SchemaSnapshot, changeset: Changeset): SchemaSnapshot | null {
  try {
    // Core clones its inputs; reactive data has to be unwrapped first.
    return applyOps(unwrap(snapshot), unwrap(changeset.ops));
  } catch (error) {
    if (error instanceof SchemaError) return null;
    throw error;
  }
}

/**
 * Schema changes waiting for review: what agents (over MCP) and others proposed without
 * applying. Each lists its changes; applying one that deletes content asks first.
 */
export function ProposedChanges() {
  const workspace = useWorkspace();
  const drafts = useQuery(() =>
    convexQuery(api.changesets.list, {
      environmentId: workspace().environment._id,
      status: "draft",
    }),
  );
  return (
    <Loading fallback={null}>
      <Show when={drafts.data.length > 0}>
        <section
          class="flex flex-col gap-4 rounded-xl border border-indigo-200 bg-brand-soft p-4 dark:border-indigo-400/20"
          aria-labelledby="proposed-heading"
        >
          <div class="flex items-start gap-3">
            <span class="flex size-8 shrink-0 items-center justify-center rounded-lg bg-surface text-brand shadow-xs ring-1 ring-indigo-200 dark:ring-indigo-400/20">
              <Icon name="sparkles" class="size-4" />
            </span>
            <div class="flex min-w-0 flex-col gap-0.5">
              <h2 id="proposed-heading" class="text-[0.9375rem] font-semibold">
                <Trans
                  message="proposedChanges.proposedChanges"
                  values={{ count: drafts.data.length }}
                  tags={{
                    span: (children) => (
                      <span class="ms-2 text-[0.8125rem] font-normal text-muted">{children}</span>
                    ),
                  }}
                />
              </h2>
              <p class="text-[0.8125rem] text-muted">
                {t("proposedChanges.schemaChangesFromAgentsCodeAndStudio")}
              </p>
            </div>
          </div>
          <For each={drafts.data} keyed={(changeset) => changeset._id}>
            {(changeset) => <ProposedChangeset changeset={changeset()} />}
          </For>
        </section>
      </Show>
    </Loading>
  );
}

/** `describeOp` prefixes each line with `+`, `~` or `-`; each gets its own colour. */
const DIFF_MARKS: Record<string, { sign: string; class: string; label: string }> = {
  "+": {
    sign: "+",
    get label() {
      return t("proposedChanges.adds");
    },
    class: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
  },
  "~": {
    sign: "~",
    get label() {
      return t("proposedChanges.changes");
    },
    class: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  },
  "-": {
    sign: "−",
    get label() {
      return t("proposedChanges.deletes");
    },
    class: "bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-300",
  },
};

function ProposedChangeset(props: { changeset: Changeset }) {
  const workspace = useWorkspace();
  const apply = useConvexMutation(api.changesets.apply);
  const discard = useConvexMutation(api.changesets.discard);
  const confirm = createConfirm<{ title: string }>();
  const snapshot = () => workspace().snapshot;
  const after = () => afterOf(snapshot(), props.changeset);
  const stale = () => props.changeset.baseSchemaVersion !== workspace().environment.schemaVersion;

  const onApply = async () => {
    if (props.changeset.destructive && !(await confirm({ title: props.changeset.title }))) return;
    try {
      await apply({
        changesetId: props.changeset._id,
        confirmDestructive: props.changeset.destructive,
      });
      toast(t("proposedChanges.schemaChangeApplied"), { description: props.changeset.title });
    } catch (error) {
      toast(t("proposedChanges.couldntApplyIt"), { description: toAppError(error).message });
    }
  };

  return (
    <article class="flex flex-col overflow-clip rounded-lg border border-line bg-surface shadow-xs">
      <div class="flex flex-wrap items-center gap-2 px-4 pt-3.5 pb-3">
        <h3 class="me-1 text-sm font-medium">{props.changeset.title}</h3>
        <Badge tone="info">
          {t("proposedChanges.from", { value: SOURCE_LABELS[props.changeset.source] })}
        </Badge>
        <Show when={props.changeset.destructive}>
          <Badge tone="danger">{t("proposedChanges.deletesContent")}</Badge>
        </Show>
        <Show when={stale()}>
          <Badge tone="warning">{t("proposedChanges.schemaChangedSince")}</Badge>
        </Show>
      </div>
      <Show
        when={after()}
        fallback={
          <p class="border-t border-line px-4 py-3 text-xs text-muted">
            {t("proposedChanges.theseChangesNoLongerFitThe")}
          </p>
        }
      >
        {(result) => (
          <ul
            aria-label={t("proposedChanges.changes")}
            class="flex flex-col gap-px border-t border-line py-1.5"
          >
            <For each={props.changeset.ops}>
              {(op) => {
                const line = () => describeOp(unwrap(op), unwrap(snapshot()), result());
                const mark = () => DIFF_MARKS[line().charAt(0)];
                return (
                  <li class="flex items-start gap-2.5 px-4 py-1 font-mono text-xs">
                    <span
                      title={mark()?.label}
                      class={`flex size-4 shrink-0 items-center justify-center rounded font-semibold ${mark()?.class ?? ""}`}
                    >
                      {mark()?.sign ?? "·"}
                    </span>
                    <span class="min-w-0 break-words text-ink">
                      {mark() ? line().slice(2) : line()}
                    </span>
                  </li>
                );
              }}
            </For>
          </ul>
        )}
      </Show>
      <div class="flex justify-end gap-2 border-t border-line bg-canvas/50 px-4 py-2.5">
        <Button
          variant="ghost"
          size="sm"
          onClick={() =>
            void discard({ changesetId: props.changeset._id })
              .then(() =>
                toast(t("proposedChanges.discarded"), { description: props.changeset.title }),
              )
              .catch((error) =>
                toast(t("proposedChanges.couldntDiscardIt"), {
                  description: toAppError(error).message,
                }),
              )
          }
        >
          {t("common.discard")}
        </Button>
        <Button
          variant="solid"
          size="sm"
          disabled={stale() || after() === null}
          title={stale() ? t("proposedChanges.proposedAgainstAnOlderSchemaAsk") : undefined}
          onClick={() => void onApply()}
        >
          {t("common.apply")}
        </Button>
      </div>
      <AlertDialog controller={confirm.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent<{ title: string }>>
          {(state) => (
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                {t("proposedChanges.apply", { title: state.payload?.title })}
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                {t("proposedChanges.itDeletesOrMovesContentWhich")}
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  {t("common.apply")}
                </AlertDialogClose>
              </div>
            </div>
          )}
        </AlertDialogContent>
      </AlertDialog>
    </article>
  );
}
