import { useQuery } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import { Button, CheckboxControl, Skeleton, StatusBadge } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

export type LocaleStatusRow = FunctionReturnType<typeof api.localization.localeStatus>[number];

const STATUS_TITLES = {
  get published() {
    return t("localePublishing.publishedAndTheDraftHasntChanged");
  },
  get changed() {
    return t("localePublishing.publishedWithNewerDraftChanges");
  },
  get draft() {
    return t("localePublishing.notPublishedYet");
  },
} as const;

/** One locale's status: the status badge, or "Not translated" when the draft has nothing in it. */
function LocaleStatusBadge(props: { row: LocaleStatusRow }) {
  return (
    <Show
      when={props.row.status !== "missing" && props.row.status}
      fallback={
        <span class="rounded-full border border-dashed border-line px-2 py-0.5 text-xs text-muted">
          {t("common.notTranslated")}
        </span>
      }
    >
      {(status) => <StatusBadge status={status()} title={STATUS_TITLES[status()]} />}
    </Show>
  );
}

/** Each locale of the entry with its publish status, for the details card. */
export function LocaleStatusList(props: { entryId: Id<"entries"> }) {
  const workspace = useWorkspace();
  const rows = useQuery(() =>
    convexQuery(api.localization.localeStatus, { entryId: props.entryId }),
  );
  const nameOf = (code: string) =>
    workspace().environment.locales.find((locale) => locale.code === code)?.displayName ?? code;
  return (
    <Loading
      fallback={
        // The locales are known: their names, with a placeholder where each status goes.
        <ul class="m-0 flex w-full list-none flex-col gap-1.5 p-0" aria-hidden="true">
          <For each={workspace().environment.locales}>
            {(locale) => (
              <li class="flex min-w-0 items-center gap-2">
                <span class="min-w-0 flex-1 truncate">{locale.displayName}</span>
                <Skeleton class="h-5 w-14 rounded-md" />
              </li>
            )}
          </For>
        </ul>
      }
    >
      <ul class="m-0 flex w-full list-none flex-col gap-1.5 p-0" aria-label={t("common.locales")}>
        <For each={rows.data}>
          {(row) => (
            <li class="flex min-w-0 items-center gap-2">
              <span class="min-w-0 flex-1 truncate" title={row.locale}>
                {nameOf(row.locale)}
              </span>
              <LocaleStatusBadge row={row} />
            </li>
          )}
        </For>
      </ul>
    </Loading>
  );
}

/**
 * Hands the entry's locale statuses to `onChange` as they arrive and change, for an editor that
 * shows them beside fields it renders before they've loaded.
 */
export function LocaleStatusFeed(props: {
  entryId: Id<"entries">;
  onChange: (rows: LocaleStatusRow[]) => void;
}) {
  const rows = useQuery(() =>
    convexQuery(api.localization.localeStatus, { entryId: props.entryId }),
  );
  createEffect(
    () => rows.data,
    (data) => {
      props.onChange(data);
    },
  );
  return null;
}

/**
 * Publishes or unpublishes chosen locales. Publishing offers the locales with a draft (those
 * with unpublished changes first checked); unpublishing, the published ones. `onConfirm` gets
 * the chosen locales, or undefined when every published locale is unpublished, which takes the
 * entry out of the stage entirely.
 */
export function LocalePublishDialog(props: {
  entryId: Id<"entries">;
  mode: "publish" | "unpublish";
  /** The locale being edited, checked by default when nothing else needs publishing. */
  locale: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onConfirm: (locales: string[] | undefined) => Promise<void>;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-md gap-0 p-0">
        <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
          <DialogTitle class="text-base font-semibold">
            {props.mode === "publish"
              ? t("localePublishing.publishLocales")
              : t("localePublishing.unpublishLocales")}
          </DialogTitle>
          <DialogDescription class="text-[0.8125rem] text-muted">
            {props.mode === "publish"
              ? t("localePublishing.fieldsSharedByEveryLocaleAre")
              : t("localePublishing.sharedFieldsStayPublishedWhileAny")}
          </DialogDescription>
        </header>
        <Loading fallback={<Skeleton class="mx-5 mb-5 h-24" />}>
          <LocaleChoice {...props} />
        </Loading>
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's body; created when it opens, so the choice starts over each time. */
function LocaleChoice(props: Parameters<typeof LocalePublishDialog>[0]) {
  const rows = useQuery(() =>
    convexQuery(api.localization.localeStatus, { entryId: props.entryId }),
  );
  return <Show when={rows.data}>{(data) => <LocaleChoiceList {...props} rows={data()} />}</Show>;
}

/** The locales to choose from, once their statuses have loaded. */
function LocaleChoiceList(
  props: Parameters<typeof LocalePublishDialog>[0] & { rows: LocaleStatusRow[] },
) {
  const workspace = useWorkspace();
  const eligible = (row: LocaleStatusRow) =>
    props.mode === "publish"
      ? row.status !== "missing"
      : row.status === "published" || row.status === "changed";
  const pending = props.rows.filter(
    (row) => props.mode === "publish" && (row.status === "draft" || row.status === "changed"),
  );
  const current = props.rows.filter((row) => row.locale === props.locale && eligible(row));
  const [checked, setChecked] = createSignal<string[]>(
    (pending.length > 0 ? pending : current).map((row) => row.locale),
  );
  const [busy, setBusy] = createSignal(false);
  const nameOf = (code: string) =>
    workspace().environment.locales.find((locale) => locale.code === code)?.displayName ?? code;
  const confirm = async () => {
    const live = props.rows.filter(eligible).map((row) => row.locale);
    const chosen = checked().filter((code) => live.includes(code));
    setBusy(true);
    try {
      await props.onConfirm(
        props.mode === "unpublish" && chosen.length === live.length ? undefined : chosen,
      );
      props.onOpenChange(false);
    } finally {
      setBusy(false);
    }
  };
  const verb = () => (props.mode === "publish" ? t("common.publish") : t("common.unpublish"));

  return (
    <>
      <ul
        class="m-0 flex list-none flex-col divide-y divide-line border-y border-line p-0"
        aria-label={t("common.locales")}
      >
        <For each={props.rows}>
          {(row) => (
            <li class={`flex items-center gap-3 px-5 py-2.5 ${eligible(row) ? "" : "opacity-60"}`}>
              <CheckboxControl
                label={`${verb()} ${nameOf(row.locale)}`}
                checked={eligible(row) && checked().includes(row.locale)}
                disabled={!eligible(row)}
                onCheckedChange={(next) =>
                  setChecked(
                    next
                      ? [...checked(), row.locale]
                      : checked().filter((code) => code !== row.locale),
                  )
                }
              />
              <span class="min-w-0 flex-1 truncate text-sm">
                {nameOf(row.locale)}
                <span class="ms-2 font-mono text-[11px] text-muted uppercase">{row.locale}</span>
              </span>
              <LocaleStatusBadge row={row} />
            </li>
          )}
        </For>
      </ul>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Button
          variant={props.mode === "publish" ? "solid" : "destructive"}
          disabled={busy() || checked().length === 0}
          onClick={() => void confirm()}
        >
          {t("localePublishing.locales", {
            count: checked().length,
            verb: verb(),
            name: nameOf(checked()[0] ?? ""),
          })}
        </Button>
      </footer>
    </>
  );
}
