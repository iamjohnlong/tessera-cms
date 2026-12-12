import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvex, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Button, Icon, SelectField, SwitchField } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { Menu, MenuContent, MenuItem, MenuItemIcon, MenuTrigger } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs, FunctionReturnType } from "convex/server";
import { createSignal, For, onCleanup, Show } from "solid-js";
import { FormError } from "~/components/settings/parts";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Translation files (L10N-08, docs/TRANSLATION-FILES.md): "Export for translation" writes the
 * chosen entries' texts as XLIFF or CSV for a translation vendor; "Import translations" reads
 * the file back, shows what changes unit by unit (with outdated sources flagged) and writes the
 * target locale's drafts. Opened from the content list's bulk bar, the entry editor's ⋯ menu and
 * Settings → Translations.
 */

type Selection = FunctionArgs<typeof api.translations.exportFile>["selection"];
type Format = FunctionArgs<typeof api.translations.exportFile>["format"];
type Preview = FunctionReturnType<typeof api.translations.previewImport>;
type UnitReport = Preview["units"][number];
type Status = UnitReport["status"];

const FORMATS: { value: Format; label: string }[] = [
  {
    value: "xliff2",
    get label() {
      return t("translationFiles.xliff20Recommended");
    },
  },
  {
    value: "xliff12",
    get label() {
      return t("translationFiles.xliff12OlderTranslationTools");
    },
  },
  {
    value: "csv",
    get label() {
      return t("translationFiles.csvSpreadsheets");
    },
  },
];

const STATUS: Record<Status, { label: string; tone: "info" | "neutral" | "warning" | "danger" }> = {
  ready: {
    get label() {
      return t("translationFiles.ready");
    },
    tone: "info",
  },
  unchanged: {
    get label() {
      return t("translationFiles.unchanged");
    },
    tone: "neutral",
  },
  outdated: {
    get label() {
      return t("translationFiles.outdated");
    },
    tone: "warning",
  },
  untranslated: {
    get label() {
      return t("common.notTranslated");
    },
    tone: "neutral",
  },
  invalid: {
    get label() {
      return t("translationFiles.invalid");
    },
    tone: "danger",
  },
  missing: {
    get label() {
      return t("translationFiles.missing");
    },
    tone: "danger",
  },
};

/** Saves `content` as a file the browser downloads. */
function download(filename: string, content: string, type: string) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

interface ExportProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Selected entries (the bulk bar, the editor); the dialog offers them first. */
  entryIds?: Id<"entries">[] | undefined;
  /** The model the entries are of; absent: every model is offered. */
  modelApiId?: string | undefined;
  /** The locale to translate into, when the caller knows it. */
  targetLocale?: string | undefined;
}

/** "Export for translation": what, which locales, which format; downloads the file. */
export function TranslationExportDialog(props: ExportProps) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-lg gap-0 p-0">
        <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
          <DialogTitle class="flex items-center gap-2 text-base font-semibold">
            <Icon name="globe" class="size-4 text-brand" />
            {t("translationFiles.exportForTranslation")}
          </DialogTitle>
          <DialogDescription class="text-[0.8125rem] text-muted">
            {t("translationFiles.aFileOfTheDraftsTexts")}
          </DialogDescription>
        </header>
        <Show when={props.open}>
          <ExportForm {...props} />
        </Show>
      </DialogContent>
    </Dialog>
  );
}

function ExportForm(props: ExportProps) {
  const workspace = useWorkspace();
  const exportFile = useConvexMutation(api.translations.exportFile);
  const environment = () => workspace().environment;
  const locales = () => environment().locales;
  const models = () =>
    workspace().snapshot.models.filter(
      (model) =>
        model.kind !== "component" && (!props.modelApiId || model.apiId === props.modelApiId),
    );
  const releases = useQuery(() =>
    convexQuery(api.releases.list, { environmentId: environment()._id }),
  );
  const [what, setWhat] = createSignal(
    props.entryIds?.length ? "entries" : `model:${models()[0]?.apiId ?? ""}`,
  );
  const chosenModel = () => (what().startsWith("model:") ? what().slice(6) : null);
  const views = useQuery(() => {
    const model = chosenModel();
    return convexQuery(
      api.views.list,
      model ? { environmentId: environment()._id, modelApiId: model } : "skip",
    );
  });
  const [viewId, setViewId] = createSignal("all");
  const [source, setSource] = createSignal(environment().defaultLocale);
  const [target, setTarget] = createSignal(
    props.targetLocale && props.targetLocale !== environment().defaultLocale
      ? props.targetLocale
      : (locales().find((locale) => locale.code !== environment().defaultLocale)?.code ?? ""),
  );
  const [format, setFormat] = createSignal<Format>("xliff2");
  const [onlyMissing, setOnlyMissing] = createSignal(false);
  const [useMemory, setUseMemory] = createSignal(true);
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string | null>(null);

  const whatOptions = () => [
    ...(props.entryIds?.length
      ? [
          {
            value: "entries",
            label: t("translationFiles.theSelectedEntries", { count: props.entryIds.length }),
          },
        ]
      : []),
    ...models().map((model) => ({
      value: `model:${model.apiId}`,
      label: `${model.kind === "singleton" ? model.displayName : t("translationFiles.every", { displayName: model.displayName })}`,
    })),
    ...(props.entryIds?.length
      ? []
      : (releases.data ?? [])
          .filter((release) => release.status === "open" || release.status === "scheduled")
          .map((release) => ({
            value: `release:${release._id}`,
            label: t("translationFiles.release", { name: release.name }),
          }))),
  ];
  const selection = (): Selection | null => {
    const value = what();
    if (value === "entries") return { kind: "entries", entryIds: props.entryIds ?? [] };
    if (value.startsWith("release:")) {
      const release = releases.data?.find((candidate) => candidate._id === value.slice(8));
      return release ? { kind: "release", releaseId: release._id } : null;
    }
    const model = chosenModel();
    if (!model) return null;
    const view = views.data?.find((candidate) => candidate._id === viewId());
    return { kind: "model", modelApiId: model, ...(view ? { viewId: view._id } : {}) };
  };
  const localeOptions = () =>
    locales().map((locale) => ({ value: locale.code, label: locale.displayName }));

  const submit = async () => {
    const chosen = selection();
    if (!chosen) return;
    setBusy(true);
    setProblem(null);
    try {
      const file = await exportFile({
        environmentId: environment()._id,
        selection: chosen,
        sourceLocale: source(),
        targetLocale: target(),
        format: format(),
        onlyMissing: onlyMissing(),
        useMemory: useMemory(),
      });
      if (file.units === 0) {
        setProblem(
          onlyMissing()
            ? t("translationFiles.everyTextIsTranslatedAlreadyNothing")
            : t("translationFiles.theseEntriesHaveNoLocalizedText"),
        );
        return;
      }
      download(
        file.filename,
        file.content,
        file.format === "csv" ? "text/csv;charset=utf-8" : "application/xliff+xml",
      );
      toast(t("translationFiles.exported", { units: file.units }), {
        description: [
          t("translationFiles.segments", { entries: file.entries, segments: file.segments }),
          file.prefilled > 0
            ? t("translationFiles.fromTheTranslationMemory", { prefilled: file.prefilled })
            : "",
          file.truncated ? t("translationFiles.moreEntriesThanOneFileHolds") : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
      props.onOpenChange(false);
    } catch (error) {
      setProblem(toAppError(error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      class="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div class="flex flex-col gap-4 border-t border-line px-5 py-4">
        <SelectField
          label={t("common.entries")}
          options={whatOptions()}
          value={what()}
          onValueChange={(value) => {
            if (value) setWhat(value);
            setViewId("all");
          }}
        />
        <Show when={chosenModel() && (views.data?.length ?? 0) > 0}>
          <SelectField
            label={t("translationFiles.savedView")}
            description={t("translationFiles.onlyTheEntriesTheViewsFilters")}
            options={[
              { value: "all", label: t("translationFiles.allEntries") },
              ...(views.data ?? []).map((view) => ({ value: view._id, label: view.name })),
            ]}
            value={viewId()}
            onValueChange={(value) => setViewId(value ?? "all")}
          />
        </Show>
        <div class="grid gap-4 sm:grid-cols-2">
          <SelectField
            label={t("translationFiles.from")}
            options={localeOptions()}
            value={source()}
            onValueChange={(value) => value && setSource(value)}
          />
          <SelectField
            label={t("translationFiles.into")}
            options={localeOptions().filter((option) => option.value !== source())}
            value={target()}
            onValueChange={(value) => value && setTarget(value)}
          />
        </div>
        <SelectField
          label={t("translationFiles.format")}
          options={FORMATS}
          value={format()}
          onValueChange={(value) => {
            const chosen = FORMATS.find((option) => option.value === value);
            if (chosen) setFormat(chosen.value);
          }}
        />
        <SwitchField
          label={t("translationFiles.onlyTextsNotYetTranslated")}
          description={t("translationFiles.leaveOutTextsTheTargetLocale")}
          checked={onlyMissing()}
          onCheckedChange={setOnlyMissing}
        />
        <SwitchField
          label={t("translationFiles.preFillFromTheTranslationMemory")}
          description={t("translationFiles.exactMatchesOfApprovedTranslationsStart")}
          checked={useMemory()}
          onCheckedChange={setUseMemory}
        />
        <FormError message={problem()} />
      </div>
      <footer class="flex items-center justify-end gap-2 border-t border-line px-5 py-3.5">
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Button
          type="submit"
          variant="solid"
          disabled={busy() || !selection() || !target() || source() === target()}
        >
          <Icon name="arrowDown" class="size-3.5" />
          {t("translationFiles.exportFile")}
        </Button>
      </footer>
    </form>
  );
}

interface ImportProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

/** "Import translations": a file, the preview of what changes, then the import and its report. */
export function TranslationImportDialog(props: ImportProps) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-3xl gap-0 p-0">
        <div class="flex max-h-[85dvh] flex-col">
          <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
            <DialogTitle class="flex items-center gap-2 text-base font-semibold">
              <Icon name="upload" class="size-4 text-brand" />
              {t("translationFiles.importTranslations")}
            </DialogTitle>
            <DialogDescription class="text-[0.8125rem] text-muted">
              {t("translationFiles.anXliffOrCsvFileExported")}
            </DialogDescription>
          </header>
          <Show when={props.open}>
            <ImportBody {...props} />
          </Show>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function ImportBody(props: ImportProps) {
  const workspace = useWorkspace();
  const client = useConvex();
  const applyImport = useConvexMutation(api.translations.applyImport);
  const [file, setFile] = createSignal<{ name: string; content: string } | null>(null);
  const [preview, setPreview] = createSignal<Preview | null>(null);
  const [result, setResult] = createSignal<FunctionReturnType<
    typeof api.translations.applyImport
  > | null>(null);
  const [applyOutdated, setApplyOutdated] = createSignal(false);
  const [busy, setBusy] = createSignal(false);
  const [problem, setProblem] = createSignal<string | null>(null);
  const languageOf = (code: string) =>
    workspace().environment.locales.find((locale) => locale.code === code)?.displayName ?? code;

  const load = async (chosen: File) => {
    setBusy(true);
    setProblem(null);
    setResult(null);
    setPreview(null);
    try {
      const content = await chosen.text();
      setFile({ name: chosen.name, content });
      setPreview(
        await client.query(api.translations.previewImport, {
          environmentId: workspace().environment._id,
          content,
        }),
      );
    } catch (error) {
      setProblem(toAppError(error).message);
    } finally {
      setBusy(false);
    }
  };
  const writable = () => {
    const counts = preview()?.counts;
    return counts ? counts.ready + (applyOutdated() ? counts.outdated : 0) : 0;
  };
  const run = async () => {
    const current = file();
    if (!current) return;
    setBusy(true);
    setProblem(null);
    try {
      const done = await applyImport({
        environmentId: workspace().environment._id,
        content: current.content,
        applyOutdated: applyOutdated(),
      });
      setResult(done);
      const failed = done.units.filter((unit) => unit.written === false).length;
      toast(t("translationFiles.imported", { written: done.written }), {
        description: [
          t("translationFiles.in", {
            entries: done.entries,
            language: languageOf(done.targetLocale),
          }),
          failed > 0 ? t("translationFiles.couldntBeSaved", { failed }) : "",
        ]
          .filter(Boolean)
          .join(" · "),
      });
    } catch (error) {
      setProblem(toAppError(error).message);
    } finally {
      setBusy(false);
    }
  };
  /** The units to show: what changes or needs attention first; unchanged and empty ones last. */
  const shown = () => {
    const report = result() ?? preview();
    const order: Record<Status, number> = {
      invalid: 0,
      missing: 1,
      outdated: 2,
      ready: 3,
      unchanged: 4,
      untranslated: 5,
    };
    return [...(report?.units ?? [])].sort((a, b) => order[a.status] - order[b.status]);
  };

  return (
    <>
      <div class="min-h-0 flex-1 overflow-y-auto border-y border-line">
        <div class="flex flex-wrap items-center gap-3 px-5 py-4">
          {/* A visible file input: keyboard, screen readers and drag-and-drop work natively. */}
          <input
            type="file"
            accept=".xlf,.xliff,.xml,.csv,application/xliff+xml,text/csv"
            aria-label={t("translationFiles.translationFile")}
            disabled={busy()}
            class="max-w-full text-[0.8125rem] text-muted file:me-3 file:h-7 file:cursor-pointer file:rounded-md file:border-0 file:bg-brand file:px-3 file:text-[0.8125rem] file:font-medium file:text-white hover:file:opacity-90"
            onChange={(event) => {
              const chosen = event.currentTarget.files?.[0];
              if (chosen) void load(chosen);
            }}
          />
        </div>
        <Show when={preview()}>
          {(report) => (
            <div class="flex flex-col gap-3 px-5 pb-4">
              <p class="m-0 text-[0.8125rem]">
                <Trans
                  message="translationFiles.fromInto"
                  values={{
                    value: report().format === "csv" ? "CSV" : "XLIFF",
                    language: languageOf(report().sourceLocale),
                    language2: languageOf(report().targetLocale),
                  }}
                  tags={{
                    span: (children) => <span class="font-medium">{children}</span>,
                    span2: (children) => <span class="font-medium">{children}</span>,
                  }}
                />
              </p>
              <ul
                class="m-0 flex list-none flex-wrap gap-1.5 p-0"
                aria-label={t("translationFiles.summary")}
              >
                <For each={Object.entries(STATUS)}>
                  {([status, look]) => {
                    const count = () =>
                      Object.entries(report().counts).find(([key]) => key === status)?.[1] ?? 0;
                    return (
                      <Show when={count() > 0}>
                        <li>
                          <Badge tone={look.tone}>
                            {count()} {look.label.toLowerCase()}
                          </Badge>
                        </li>
                      </Show>
                    );
                  }}
                </For>
              </ul>
              <Show when={report().counts.outdated > 0 && !result()}>
                <SwitchField
                  label={t("translationFiles.alsoImportTheOutdated", {
                    outdated: report().counts.outdated,
                  })}
                  description={t("translationFiles.theirSourceChangedSinceTheExport")}
                  checked={applyOutdated()}
                  onCheckedChange={setApplyOutdated}
                />
              </Show>
            </div>
          )}
        </Show>
        <Show when={shown().length > 0}>
          <div
            aria-hidden="true"
            class="hidden grid-cols-2 gap-2 border-t border-line px-5 py-2 text-xs text-muted sm:grid"
          >
            <span>
              {t("translationFiles.now", {
                language: languageOf((result() ?? preview())?.targetLocale ?? ""),
              })}
            </span>
            <span>{t("translationFiles.imported2")}</span>
          </div>
          <ul
            class="m-0 flex list-none flex-col divide-y divide-line border-t border-line p-0"
            aria-label={t("common.translations")}
          >
            <For each={shown()}>
              {(unit) => (
                <li class="flex flex-col gap-1.5 px-5 py-3">
                  <div class="flex min-w-0 items-center gap-2">
                    <span class="min-w-0 truncate text-[0.8125rem]">
                      <span class="font-medium">{unit.entryTitle ?? unit.entryId}</span>
                      <span class="text-muted"> › {unit.location}</span>
                    </span>
                    <span class="ms-auto flex shrink-0 items-center gap-1.5">
                      <Show when={unit.written === true}>
                        <Badge tone="success">
                          <Icon name="check" class="size-3" />
                          {t("common.saved")}
                        </Badge>
                      </Show>
                      <Show when={unit.written === false}>
                        <Badge tone="danger">{t("translationFiles.notSaved")}</Badge>
                      </Show>
                      <Show when={unit.written === undefined}>
                        <Badge tone={STATUS[unit.status].tone}>{STATUS[unit.status].label}</Badge>
                      </Show>
                    </span>
                  </div>
                  <Show when={unit.problem}>
                    <p class="m-0 text-xs text-amber-700 dark:text-amber-300">{unit.problem}</p>
                  </Show>
                  <Show when={unit.after !== null && unit.status !== "unchanged"}>
                    <div class="grid gap-2 text-[0.8125rem] sm:grid-cols-2">
                      <p
                        class="m-0 rounded-md bg-canvas px-2.5 py-1.5 whitespace-pre-line break-words text-muted ring-1 ring-line ring-inset"
                        title={t("translationFiles.now2")}
                      >
                        <Show
                          when={unit.before}
                          fallback={<span class="italic">{t("common.empty")}</span>}
                        >
                          <span class="line-through decoration-red-400/70">{unit.before}</span>
                        </Show>
                      </p>
                      <p
                        class="m-0 rounded-md bg-brand-soft/40 px-2.5 py-1.5 whitespace-pre-line break-words ring-1 ring-brand/30 ring-inset"
                        title={t("translationFiles.imported2")}
                      >
                        {unit.after}
                      </p>
                    </div>
                  </Show>
                </li>
              )}
            </For>
          </ul>
        </Show>
        <div class="px-5">
          <FormError message={problem()} />
        </div>
      </div>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <Show
          when={!result()}
          fallback={
            <Button variant="solid" onClick={() => props.onOpenChange(false)}>
              {t("common.done")}
            </Button>
          }
        >
          <DialogClose>{t("common.cancel")}</DialogClose>
          <Button variant="solid" disabled={busy() || writable() === 0} onClick={() => void run()}>
            {t("translationFiles.importTranslations2", { count: writable() })}
          </Button>
        </Show>
      </footer>
    </>
  );
}

/** The bulk bar's "Translations" menu: export the selection, import a file. */
export function BulkTranslationFiles(props: {
  modelApiId: string;
  locale: string;
  entryIds: Id<"entries">[];
  disabled: boolean;
}) {
  const workspace = useWorkspace();
  const [exporting, setExporting] = createSignal(false);
  const [importing, setImporting] = createSignal(false);
  return (
    <Show when={workspace().environment.locales.length > 1}>
      <Menu>
        <MenuTrigger data-variant="ghost" data-size="sm" disabled={props.disabled}>
          <Icon name="globe" class="size-3.5" />
          {t("common.translations")}
          <Icon name="chevronDown" class="size-3.5" />
        </MenuTrigger>
        <MenuContent align="center" class="min-w-52">
          <MenuItem onSelect={() => setExporting(true)}>
            <MenuItemIcon>
              <Icon name="arrowDown" />
            </MenuItemIcon>
            {t("translationFiles.exportForTranslation2")}
          </MenuItem>
          <Show when={workspace().permissions.includes("content:update")}>
            <MenuItem onSelect={() => setImporting(true)}>
              <MenuItemIcon>
                <Icon name="upload" />
              </MenuItemIcon>
              {t("translationFiles.importTranslations3")}
            </MenuItem>
          </Show>
        </MenuContent>
      </Menu>
      <TranslationExportDialog
        open={exporting()}
        onOpenChange={setExporting}
        entryIds={props.entryIds}
        modelApiId={props.modelApiId}
        targetLocale={props.locale}
      />
      <TranslationImportDialog open={importing()} onOpenChange={setImporting} />
    </Show>
  );
}

/** What the entry editor's ⋯ menu asked for: a dialog for one entry. */
const [entryRequest, setEntryRequest] = createSignal<{
  kind: "export" | "import";
  entryId: Id<"entries">;
} | null>(null);

/** The entry editor's ⋯ menu items. */
export function EntryTranslationFileItems(props: { entryId: Id<"entries"> }) {
  const workspace = useWorkspace();
  return (
    <Show when={workspace().environment.locales.length > 1}>
      <MenuItem onSelect={() => setEntryRequest({ kind: "export", entryId: props.entryId })}>
        <MenuItemIcon>
          <Icon name="arrowDown" />
        </MenuItemIcon>
        {t("translationFiles.exportForTranslation2")}
      </MenuItem>
      <Show when={workspace().permissions.includes("content:update")}>
        <MenuItem onSelect={() => setEntryRequest({ kind: "import", entryId: props.entryId })}>
          <MenuItemIcon>
            <Icon name="upload" />
          </MenuItemIcon>
          {t("translationFiles.importTranslations3")}
        </MenuItem>
      </Show>
    </Show>
  );
}

/** The entry editor's dialogs, opened from its ⋯ menu. */
export function EntryTranslationFileDialogs(props: {
  entryId: Id<"entries">;
  modelApiId: string;
  locale: string;
}) {
  const request = () => {
    const current = entryRequest();
    return current?.entryId === props.entryId ? current : null;
  };
  // A request for an editor that's gone mustn't open its dialog when the entry opens again.
  onCleanup(() => {
    if (request()) setEntryRequest(null);
  });
  const close = (open: boolean) => {
    if (!open) setEntryRequest(null);
  };
  return (
    <>
      <TranslationExportDialog
        open={request()?.kind === "export"}
        onOpenChange={close}
        entryIds={[props.entryId]}
        modelApiId={props.modelApiId}
        targetLocale={props.locale}
      />
      <TranslationImportDialog open={request()?.kind === "import"} onOpenChange={close} />
    </>
  );
}
