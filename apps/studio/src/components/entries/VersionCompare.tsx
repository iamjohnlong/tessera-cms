import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  describeValue,
  diffEntryData,
  type FieldChange,
  type FieldDef,
  type ModelDef,
  type TextSegment,
} from "@tessera-cms/core";
import { Badge, Button, Icon, relativeTime, SelectField, Skeleton } from "@tessera-cms/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs } from "convex/server";
import { createSignal, For, Loading, Match, Show, Switch, untrack } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import type { EntryView } from "./EntryEditor";
import { announceRestored } from "./restoredValues";

type VersionRef = FunctionArgs<typeof api.versions.data>["ref"];

/** A version to pick: the draft, a published revision or a draft history snapshot. */
interface VersionOption {
  key: string;
  label: string;
  ref: VersionRef;
}

const CHANGE_BADGES = {
  added: {
    tone: "success",
    get label() {
      return t("common.added");
    },
  },
  removed: {
    tone: "danger",
    get label() {
      return t("versionCompare.cleared");
    },
  },
  changed: {
    tone: "info",
    get label() {
      return t("versionCompare.changed");
    },
  },
} as const;

/**
 * "Compare versions" for the History tab: a dialog that diffs two versions of the entry in the
 * current locale (with the shared fields), field by field, and restores the older one into the
 * draft, whole or one field at a time.
 */
export function VersionCompare(props: {
  entry: EntryView;
  model: ModelDef;
  /** A version key (`rev:<stage>:<revision>`) to open the dialog with, chosen elsewhere. */
  pick?: string | undefined;
  onPickChange?: (key: string | undefined) => void;
}) {
  const workspace = useWorkspace();
  const [buttonOpen, setButtonOpen] = createSignal(false);
  const open = () => buttonOpen() || props.pick !== undefined;
  const setOpen = (next: boolean) => {
    setButtonOpen(next);
    if (!next) props.onPickChange?.(undefined);
  };
  return (
    <>
      <Button size="sm" class="self-start" onClick={() => setOpen(true)}>
        <Icon name="columns" class="size-3.5" />
        {t("versionCompare.compareVersions")}
      </Button>
      <Dialog open={open()} onOpenChange={setOpen}>
        <DialogBackdrop />
        <DialogContent class="flex max-h-[85dvh] w-full max-w-3xl flex-col gap-0 p-0">
          <header class="flex flex-col gap-1 border-b border-line px-5 pt-5 pb-4">
            <DialogTitle class="text-base font-semibold">
              {t("versionCompare.compareVersions")}
            </DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              {t("versionCompare.onlyTheFieldsThatDifferIn", {
                locale: languageName(workspace().environment.locales, props.entry.locale),
              })}
            </DialogDescription>
          </header>
          <Show when={open()}>
            <Loading fallback={<Skeleton class="m-5 h-40" />}>
              <CompareBody entry={props.entry} model={props.model} initialFrom={props.pick} />
            </Loading>
          </Show>
        </DialogContent>
      </Dialog>
    </>
  );
}

/** The version pickers and the changes; created when the dialog opens. */
function CompareBody(props: {
  entry: EntryView;
  model: ModelDef;
  initialFrom?: string | undefined;
}) {
  const workspace = useWorkspace();
  const versions = useQuery(() => convexQuery(api.entries.versions, { entryId: props.entry.id }));
  const history = useQuery(() =>
    convexQuery(api.entries.draftHistory, { entryId: props.entry.id }),
  );
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;
  const options = (): VersionOption[] => {
    const list: VersionOption[] = [
      { key: "draft", label: t("versionCompare.currentDraft"), ref: { kind: "draft" } },
    ];
    for (const row of versions.data) {
      // A revision's shared-fields row stands for the whole publish.
      if (row.locale !== "*") continue;
      list.push({
        key: `rev:${row.stage}:${row.revision}`,
        label: t("versionCompare.revision", {
          revision: row.revision,
          stage: stageName(row.stage),
          relativeTime: relativeTime(row.createdAt),
        }),
        ref: { kind: "revision", revision: row.revision, stage: row.stage },
      });
    }
    for (const row of history.data) {
      if (row.locale !== props.entry.locale) continue;
      const author = row.byToken ? t("common.apiToken") : (row.author ?? t("common.unknownUser"));
      list.push({
        key: `snap:${row._id}`,
        label: t("versionCompare.draftBy", { author, relativeTime: relativeTime(row.updatedAt) }),
        ref: { kind: "snapshot", snapshotId: row._id },
      });
    }
    return list;
  };
  // The newest published revision, else the draft as it was before its latest edits. A chosen
  // version stays chosen when the list changes (a restore adds a draft snapshot).
  const [fromKey, setFromKey] = createSignal<string>((previous) => {
    const keep = previous ?? untrack(() => props.initialFrom);
    return keep !== undefined && options().some((option) => option.key === keep)
      ? keep
      : (options().find((option) => option.key !== "draft")?.key ?? "draft");
  });
  const [toKey, setToKey] = createSignal("draft");
  const option = (key: string) =>
    options().find((candidate) => candidate.key === key) ?? (options()[0] as VersionOption);
  const choices = () => options().map(({ key, label }) => ({ value: key, label }));

  return (
    <>
      <div class="grid gap-3 border-b border-line px-5 py-4 sm:grid-cols-2">
        <SelectField
          label={t("versionCompare.version")}
          options={choices()}
          value={fromKey()}
          onValueChange={(key) => key && setFromKey(key)}
        />
        <SelectField
          label={t("versionCompare.comparedWith")}
          options={choices()}
          value={toKey()}
          onValueChange={(key) => key && setToKey(key)}
        />
      </div>
      <Loading fallback={<Skeleton class="m-5 h-32" />}>
        <ChangeList
          entry={props.entry}
          model={props.model}
          from={option(fromKey())}
          to={option(toKey())}
        />
      </Loading>
    </>
  );
}

/** The fields that differ from `from` to `to`, and restoring `from` into the draft. */
function ChangeList(props: {
  entry: EntryView;
  model: ModelDef;
  from: VersionOption;
  to: VersionOption;
}) {
  const workspace = useWorkspace();
  const restore = useConvexMutation(api.versions.restore);
  const confirmRestore = createConfirm();
  const [busy, setBusy] = createSignal(false);
  const before = useQuery(() =>
    convexQuery(api.versions.data, {
      entryId: props.entry.id,
      locale: props.entry.locale,
      ref: props.from.ref,
    }),
  );
  const after = useQuery(() =>
    convexQuery(api.versions.data, {
      entryId: props.entry.id,
      locale: props.entry.locale,
      ref: props.to.ref,
    }),
  );
  const changes = () =>
    diffEntryData(props.model, workspace().snapshot, before.data ?? {}, after.data ?? {});
  // The draft is what restoring writes to, so there's nothing to restore from it.
  const canRestore = () =>
    props.from.ref.kind !== "draft" &&
    workspace().permissions.some((permission) => permission === "content:update");
  const language = () => languageName(workspace().environment.locales, props.entry.locale);

  const run = async (fields?: string[]) => {
    setBusy(true);
    try {
      const data = await restore({
        entryId: props.entry.id,
        locale: props.entry.locale,
        ref: props.from.ref,
        ...(fields ? { fields } : {}),
      });
      announceRestored({
        entryId: props.entry.id,
        locale: props.entry.locale,
        data,
        at: Date.now(),
      });
      const what = fields
        ? (props.model.fields.find((field) => field.apiId === fields[0])?.displayName ?? fields[0])
        : t("versionCompare.theVersion");
      toast(t("versionCompare.restoredIntoTheDraft", { what }), { description: props.from.label });
    } catch (error) {
      toast(t("versionCompare.couldntRestore"), { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div class="min-h-0 flex-1 overflow-y-auto px-5 py-4">
        <Show
          when={before.data && after.data}
          fallback={
            <p class="m-0 text-sm text-muted">{t("versionCompare.thisVersionHasNoContentHere")}</p>
          }
        >
          <Show
            when={changes().length > 0}
            fallback={
              <p class="m-0 flex items-center gap-2 py-6 text-sm text-muted">
                <Icon name="circleCheck" class="size-4" />
                {t("versionCompare.noDifferencesInOrTheShared", { locale: language() })}
              </p>
            }
          >
            <ul
              class="m-0 flex list-none flex-col gap-3 p-0"
              aria-label={t("versionCompare.changedFields")}
            >
              <For each={changes()}>
                {(change) => (
                  <ChangeRow
                    change={change}
                    model={props.model}
                    entry={props.entry}
                    restore={
                      canRestore()
                        ? {
                            label: t("versionCompare.from", {
                              displayName: change.displayName,
                              label: props.from.label,
                            }),
                            busy: busy(),
                            onRestore: () => void run([change.apiId]),
                          }
                        : undefined
                    }
                  />
                )}
              </For>
            </ul>
          </Show>
        </Show>
      </div>
      <footer class="flex items-center justify-between gap-3 border-t border-line px-5 py-3.5">
        <span class="text-xs text-muted">
          {t("versionCompare.fieldsDiffer", { count: changes().length })}
        </span>
        <div class="flex items-center gap-2">
          <DialogClose>{t("common.close")}</DialogClose>
          <Show when={canRestore()}>
            <Button
              variant="solid"
              disabled={busy() || !before.data || changes().length === 0}
              onClick={() =>
                void confirmRestore().then((confirmed) => {
                  if (confirmed) void run();
                })
              }
            >
              <Icon name="history" class="size-4" />
              {t("versionCompare.restoreThisVersion")}
            </Button>
          </Show>
        </div>
      </footer>
      <AlertDialog controller={confirmRestore.controller}>
        <AlertDialogBackdrop />
        <AlertDialogContent>
          <div class="flex flex-col gap-4">
            <AlertDialogTitle class="text-base font-semibold">
              {t("versionCompare.restoreThisVersionIntoTheDraft")}
            </AlertDialogTitle>
            <AlertDialogDescription class="text-sm text-muted">
              {t("versionCompare.everyFieldInAndTheShared", {
                locale: language(),
                label: props.from.label,
              })}
            </AlertDialogDescription>
            <div class="flex justify-end gap-2">
              <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
              <AlertDialogClose data-variant="solid" value="confirm">
                {t("versionCompare.restoreVersion")}
              </AlertDialogClose>
            </div>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

/** One changed field: what changed, readably, and its restore button. */
function ChangeRow(props: {
  change: FieldChange;
  model: ModelDef;
  entry: EntryView;
  restore: { label: string; busy: boolean; onRestore: () => void } | undefined;
}) {
  const field = () =>
    props.model.fields.find((candidate) => candidate.id === props.change.fieldId) as FieldDef;
  const badge = () => CHANGE_BADGES[props.change.change];
  return (
    <li class="flex flex-col gap-2.5 rounded-lg border border-line bg-surface px-4 py-3">
      <div class="flex items-center gap-2">
        <span class="text-[0.8125rem] font-medium">{props.change.displayName}</span>
        <Show when={props.change.localized}>
          <Icon name="globe" class="size-3 text-muted" label={t("versionCompare.localized")} />
        </Show>
        <Badge tone={badge().tone}>{badge().label}</Badge>
        <Show when={props.restore}>
          {(restore) => (
            <Button
              size="sm"
              variant="ghost"
              class="ms-auto"
              title={t("versionCompare.restore", { label: restore().label })}
              disabled={restore().busy}
              onClick={() => restore().onRestore()}
            >
              <Icon name="history" class="size-3.5" />
              <Trans
                message="versionCompare.restore2"
                values={{ label: restore().label }}
                tags={{ span: (children) => <span class="sr-only">{children}</span> }}
              />
            </Button>
          )}
        </Show>
      </div>
      <Switch>
        <Match when={props.change.detail.kind === "text" && props.change.detail}>
          {(detail) => <Segments segments={detail().segments} />}
        </Match>
        <Match when={props.change.detail.kind === "richText" && props.change.detail}>
          {(detail) => (
            <>
              <Segments segments={detail().segments} />
              <Notes notes={detail().notes} />
            </>
          )}
        </Match>
        <Match when={props.change.detail.kind === "component" && props.change.detail}>
          {(detail) => <Notes notes={detail().notes} />}
        </Match>
        <Match when={props.change.detail.kind === "items" && props.change.detail}>
          {(detail) => (
            <div class="flex flex-col gap-1">
              <ItemList
                field={field()}
                items={detail().added}
                sign="+"
                locale={props.entry.locale}
              />
              <ItemList
                field={field()}
                items={detail().removed}
                sign="−"
                locale={props.entry.locale}
              />
              <Show when={detail().reordered}>
                <Notes notes={[t("versionCompare.orderChanged")]} />
              </Show>
            </div>
          )}
        </Match>
        <Match when={props.change.detail.kind === "value" && props.change.detail}>
          {(detail) => (
            <p class="m-0 flex flex-wrap items-center gap-2 text-[0.8125rem]">
              <span class="text-muted line-through decoration-red-500/60">{detail().before}</span>
              <Icon name="arrowRight" class="size-3.5 text-muted" />
              <span>{detail().after}</span>
            </p>
          )}
        </Match>
      </Switch>
    </li>
  );
}

/** A word diff: insertions highlighted green, deletions red and struck through. */
export function Segments(props: { segments: TextSegment[] }) {
  return (
    <p class="m-0 text-[0.8125rem] leading-6 break-words whitespace-pre-wrap">
      <For each={props.segments}>
        {(segment) =>
          segment.op === "equal" ? (
            <span>{segment.text}</span>
          ) : segment.op === "insert" ? (
            <ins class="rounded-sm bg-emerald-500/15 text-emerald-800 no-underline dark:text-emerald-300">
              {segment.text}
            </ins>
          ) : (
            <del class="rounded-sm bg-red-500/15 text-red-700 decoration-red-500/60 dark:text-red-300">
              {segment.text}
            </del>
          )
        }
      </For>
    </p>
  );
}

export function Notes(props: { notes: string[] }) {
  return (
    <ul class="m-0 flex list-none flex-col gap-1 p-0 text-xs text-muted">
      <For each={props.notes}>
        {(note) => (
          <li class="flex items-center gap-1.5">
            <Icon name="chevronRight" class="size-3" />
            {note}
          </li>
        )}
      </For>
    </ul>
  );
}

/** Items one side has: entries by title, assets by file name, anything else as text. */
export function ItemList(props: {
  field: FieldDef;
  items: unknown[];
  sign: "+" | "−";
  locale: string;
}) {
  const workspace = useWorkspace();
  const ids = () => props.items.filter((item): item is string => typeof item === "string");
  const kind = () =>
    props.field.type === "reference" ? "entry" : props.field.type === "asset" ? "asset" : "value";
  const entries = useQuery(() => ({
    ...convexQuery(api.entries.summaries, {
      environmentId: workspace().environment._id,
      entryIds: ids(),
      locale: props.locale,
    }),
    enabled: kind() === "entry" && ids().length > 0,
  }));
  const assets = useQuery(() => ({
    ...convexQuery(api.assets.getMany, {
      environmentId: workspace().environment._id,
      assetIds: ids(),
    }),
    enabled: kind() === "asset" && ids().length > 0,
  }));
  const label = (item: unknown, index: number) => {
    if (kind() === "entry") {
      const summary = entries.data?.[index];
      return summary === null
        ? t("versionCompare.missingEntry")
        : (summary?.title ?? t("common.untitled"));
    }
    if (kind() === "asset")
      return assets.data?.[index]?.fileName ?? t("versionCompare.missingAsset");
    return describeValue({ ...props.field, list: false }, workspace().snapshot, item);
  };
  return (
    <ul class="m-0 flex list-none flex-col gap-1 p-0 text-[0.8125rem]">
      <For each={props.items}>
        {(item, index) => (
          <li
            class={`flex items-center gap-2 rounded-md px-2 py-1 ${
              props.sign === "+"
                ? "bg-emerald-500/10 text-emerald-800 dark:text-emerald-300"
                : "bg-red-500/10 text-red-700 dark:text-red-300"
            }`}
          >
            <span aria-hidden="true" class="w-3 font-mono">
              {props.sign}
            </span>
            <span class="sr-only">
              {props.sign === "+" ? t("common.added") : t("versionCompare.removed")}
            </span>
            {label(item, index())}
          </li>
        )}
      </For>
    </ul>
  );
}

/** A locale's display name ("German"), or its code when it isn't configured. */
function languageName(locales: { code: string; displayName: string }[], code: string) {
  return locales.find((locale) => locale.code === code)?.displayName ?? code;
}
