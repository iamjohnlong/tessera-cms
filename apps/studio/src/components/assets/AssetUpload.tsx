import type { JSX } from "@solidjs/web";
import { useConvexAction } from "@tessera-cms/convex-solid";
import { Button, Icon, TextField } from "@tessera-cms/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { toast } from "@ui-sdk/solid/toast";
import { type Accessor, createContext, createSignal, onSettled, Show, useContext } from "solid-js";
import { SpinnerIcon } from "~/components/Spinner";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useUploader } from "~/lib/upload";
import { useWorkspace } from "~/lib/workspace";

interface Uploads {
  /** What's being added right now, e.g. "Uploading 3 files…"; null when idle. */
  busy: Accessor<string | null>;
  send: (files: File[]) => Promise<void>;
  /** Opens the file dialog. */
  choose: () => void;
  importUrl: (url: string) => Promise<void>;
}

const UploadsContext = createContext<Uploads>();

function useUploads(): Uploads {
  const uploads = useContext(UploadsContext);
  if (!uploads) throw new Error("Upload controls must be inside <AssetUploads>");
  return uploads;
}

/**
 * Adds files to the library for the controls inside it: files chosen with the dialog, dropped on
 * a drop target, pasted anywhere on the page, or imported from a URL. Reports the resulting
 * asset ids (existing ones for files already in the library).
 */
export function AssetUploads(props: {
  /** File input `accept`, e.g. "image/*". */
  accept?: string | undefined;
  onUploaded?: (assetIds: Id<"assets">[]) => void;
  /** The folder new files go into; the root without. */
  folderId?: Id<"assetFolders"> | undefined;
  children: JSX.Element;
}) {
  const workspace = useWorkspace();
  const upload = useUploader();
  const importFromUrl = useConvexAction(api.assets.importFromUrl);
  const [busy, setBusy] = createSignal<string | null>(null);
  let input: HTMLInputElement | undefined;

  const send = async (files: File[]) => {
    if (files.length === 0 || busy()) return;
    setBusy(t("assetUpload.uploadingFiles", { count: files.length, name: files[0]?.name }));
    try {
      // Large files report how far they are (multipart uploads to R2 take a while).
      const results = await upload(
        workspace().environment._id,
        files,
        props.folderId,
        (file, sent) =>
          setBusy(
            t("assetUpload.uploading", {
              name: file.name,
              value: Math.floor((sent / Math.max(file.size, 1)) * 100),
            }),
          ),
      );
      const duplicates = results.filter((result) => result.duplicate).length;
      toast(t("assetUpload.filesUploaded", { count: results.length }), {
        ...(duplicates > 0
          ? { description: t("assetUpload.alreadyInTheLibraryTheExisting", { duplicates }) }
          : {}),
      });
      props.onUploaded?.(results.map((result) => result.assetId));
    } catch (error) {
      toast(t("assetUpload.uploadFailed"), { description: toAppError(error).message });
    } finally {
      setBusy(null);
    }
  };

  /** Imports one file; failures are thrown for the form to show. */
  const importUrl = async (url: string) => {
    setBusy(t("assetUpload.importing"));
    try {
      const result = await importFromUrl({
        environmentId: workspace().environment._id,
        url,
        ...(props.folderId ? { folderId: props.folderId } : {}),
      });
      toast(
        result.duplicate ? t("assetUpload.alreadyInTheLibrary") : t("assetUpload.fileImported"),
      );
      props.onUploaded?.([result.assetId]);
    } finally {
      setBusy(null);
    }
  };

  // Pasted files (screenshots, copied images) upload as if dropped.
  onSettled(() => {
    const onPaste = (event: ClipboardEvent) => {
      const files = [...(event.clipboardData?.files ?? [])];
      if (files.length === 0) return;
      event.preventDefault();
      void send(files);
    };
    document.addEventListener("paste", onPaste);
    return () => document.removeEventListener("paste", onPaste);
  });

  return (
    <UploadsContext value={{ busy, send, choose: () => input?.click(), importUrl }}>
      <input
        ref={(element) => {
          input = element;
        }}
        type="file"
        multiple
        accept={props.accept}
        class="sr-only"
        tabindex={-1}
        aria-hidden="true"
        onChange={(event) => {
          void send([...(event.currentTarget.files ?? [])]);
          event.currentTarget.value = "";
        }}
      />
      {props.children}
    </UploadsContext>
  );
}

/** Opens the file dialog; shows progress while files are being added. */
export function UploadButton(props: {
  label?: string;
  variant?: "solid" | "outline";
  size?: "sm" | "md";
}) {
  const uploads = useUploads();
  return (
    <Button
      variant={props.variant ?? "solid"}
      size={props.size}
      disabled={uploads.busy() !== null}
      onClick={() => uploads.choose()}
    >
      <Show when={uploads.busy()} fallback={<Icon name="upload" />}>
        <SpinnerIcon class="size-4" />
      </Show>
      {props.label ?? t("assetUpload.upload")}
    </Button>
  );
}

/** A popover with a URL field that imports one file into the library. */
export function ImportFromUrlButton(props: { size?: "sm" | "md" }) {
  const uploads = useUploads();
  const [open, setOpen] = createSignal(false);
  const [url, setUrl] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);

  const submit = async () => {
    setError(null);
    try {
      await uploads.importUrl(url());
      setOpen(false);
      setUrl("");
    } catch (cause) {
      setError(toAppError(cause).message);
    }
  };

  return (
    <Popover open={open()} onOpenChange={setOpen}>
      <PopoverTrigger data-size={props.size === "sm" ? "sm" : undefined}>
        <Icon name="link" />
        {t("assetUpload.importFromUrl")}
      </PopoverTrigger>
      <PopoverContent class="w-96">
        <form
          class="flex flex-col gap-3"
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div class="flex flex-col gap-0.5">
            <PopoverTitle class="text-sm font-semibold">
              {t("assetUpload.importFromUrl")}
            </PopoverTitle>
            <p class="text-xs text-muted">{t("assetUpload.theFileIsDownloadedAndStored")}</p>
          </div>
          <TextField
            label={t("assetUpload.fileUrl")}
            type="url"
            placeholder="https://example.com/photo.jpg"
            value={url()}
            error={error() ?? undefined}
            onValueChange={setUrl}
          />
          <div class="flex justify-end">
            <Button
              type="submit"
              variant="solid"
              size="sm"
              disabled={uploads.busy() !== null || !url().trim()}
            >
              {t("assetUpload.import")}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

/**
 * Accepts files dragged onto its children. `overlay` covers them with a drop hint while files
 * are dragged over (for a whole page); otherwise children get `data-dragging` to style.
 */
export function AssetDropTarget(props: {
  /** Names the drop region. */
  label: string;
  children: JSX.Element;
  class?: string;
  overlay?: boolean;
}) {
  const uploads = useUploads();
  const [dragging, setDragging] = createSignal(false);
  // dragenter and dragleave fire for every child crossed; a depth count tells when it's left.
  let depth = 0;
  const carriesFiles = (event: DragEvent) => event.dataTransfer?.types.includes("Files") ?? false;

  return (
    <section
      aria-label={props.label}
      class={`relative ${props.class ?? ""}`}
      data-dragging={dragging() ? "" : undefined}
      onDragEnter={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        depth++;
        setDragging(true);
      }}
      onDragOver={(event) => {
        if (carriesFiles(event)) event.preventDefault();
      }}
      onDragLeave={() => {
        depth = Math.max(0, depth - 1);
        if (depth === 0) setDragging(false);
      }}
      onDrop={(event) => {
        if (!carriesFiles(event)) return;
        event.preventDefault();
        depth = 0;
        setDragging(false);
        void uploads.send([...(event.dataTransfer?.files ?? [])]);
      }}
    >
      {props.children}
      <Show when={props.overlay && dragging()}>
        <div
          aria-hidden="true"
          class="pointer-events-none absolute inset-2 z-30 flex justify-center rounded-2xl border-2 border-dashed border-brand bg-brand-soft/90 text-brand backdrop-blur-[2px]"
        >
          {/* Sticky, so the hint stays in view however far the library is scrolled. */}
          <div class="sticky top-[30vh] mt-[25vh] flex h-fit flex-col items-center gap-3">
            <span class="flex size-12 items-center justify-center rounded-full bg-surface shadow-sm">
              <Icon name="upload" class="size-5" />
            </span>
            <p class="text-sm font-semibold">{t("assetUpload.dropFilesToUpload")}</p>
            <p class="text-xs opacity-80">{t("assetUpload.filesAlreadyInTheLibraryArent")}</p>
          </div>
        </div>
      </Show>
    </section>
  );
}

/** The live progress message, for screen readers and as a visible note. */
export function UploadStatus(props: { class?: string; idle?: string }) {
  const uploads = useUploads();
  return (
    <span role="status" class={props.class ?? "text-xs text-muted"}>
      {uploads.busy() ?? props.idle ?? ""}
    </span>
  );
}

/**
 * A compact drop zone with its own buttons: drop files on it, paste them anywhere on the page,
 * choose them with the file dialog, or import one from a URL.
 */
export function AssetUpload(props: {
  /** File input `accept`, e.g. "image/*". */
  accept?: string | undefined;
  onUploaded?: (assetIds: Id<"assets">[]) => void;
}) {
  return (
    <AssetUploads accept={props.accept} onUploaded={props.onUploaded}>
      <AssetDropTarget
        label={t("assetUpload.uploadFiles")}
        class="group/drop flex flex-wrap items-center gap-3 rounded-xl border border-dashed border-zinc-300 bg-canvas/50 px-4 py-3 transition-colors data-[dragging]:border-brand data-[dragging]:bg-brand-soft dark:border-zinc-700"
      >
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-surface text-muted shadow-xs group-data-[dragging]/drop:text-brand">
          <Icon name="upload" />
        </span>
        <span class="flex min-w-0 flex-1 flex-col">
          <span class="text-[0.8125rem] font-medium">
            {t("assetUpload.dropFilesHereOrPasteThem")}
          </span>
          <UploadStatus
            class="truncate text-xs text-muted"
            idle={t("assetUpload.orChooseThemFromYourDevice")}
          />
        </span>
        <span class="flex items-center gap-2">
          <ImportFromUrlButton size="sm" />
          <UploadButton label={t("assetUpload.chooseFiles")} size="sm" />
        </span>
      </AssetDropTarget>
    </AssetUploads>
  );
}
