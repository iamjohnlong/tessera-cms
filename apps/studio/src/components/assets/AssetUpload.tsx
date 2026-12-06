import { useConvexAction } from "@tessera/convex-solid";
import { Button, TextField } from "@tessera/ui";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, onSettled, Show } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useUploader } from "~/lib/upload";
import { useWorkspace } from "~/lib/workspace";

/**
 * Adds files to the library: drop them on the zone, paste them anywhere on the page, choose them
 * with the file dialog, or import one from a URL. Reports the resulting asset ids (existing ones
 * for files already in the library).
 */
export function AssetUpload(props: {
  /** File input `accept`, e.g. "image/*". */
  accept?: string | undefined;
  onUploaded?: (assetIds: Id<"assets">[]) => void;
}) {
  const workspace = useWorkspace();
  const upload = useUploader();
  const importFromUrl = useConvexAction(api.assets.importFromUrl);
  const [busy, setBusy] = createSignal<string | null>(null);
  const [dragging, setDragging] = createSignal(false);
  const [urlOpen, setUrlOpen] = createSignal(false);
  const [url, setUrl] = createSignal("");
  const [urlError, setUrlError] = createSignal<string | null>(null);
  let input: HTMLInputElement | undefined;

  const send = async (files: File[]) => {
    if (files.length === 0 || busy()) return;
    setBusy(
      files.length === 1 ? `Uploading ${files[0]?.name}…` : `Uploading ${files.length} files…`,
    );
    try {
      const results = await upload(workspace().environment._id, files);
      const duplicates = results.filter((result) => result.duplicate).length;
      toast(results.length === 1 ? "File uploaded" : `${results.length} files uploaded`, {
        ...(duplicates > 0
          ? { description: `${duplicates} already in the library; the existing asset is used.` }
          : {}),
      });
      props.onUploaded?.(results.map((result) => result.assetId));
    } catch (error) {
      toast("Upload failed", { description: toAppError(error).message });
    } finally {
      setBusy(null);
    }
  };

  const submitUrl = async () => {
    setUrlError(null);
    setBusy("Importing…");
    try {
      const result = await importFromUrl({
        environmentId: workspace().environment._id,
        url: url(),
      });
      toast(result.duplicate ? "Already in the library" : "File imported");
      setUrlOpen(false);
      setUrl("");
      props.onUploaded?.([result.assetId]);
    } catch (error) {
      setUrlError(toAppError(error).message);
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
    <section
      aria-label="Upload files"
      onDragOver={(event) => {
        event.preventDefault();
        setDragging(true);
      }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => {
        event.preventDefault();
        setDragging(false);
        void send([...(event.dataTransfer?.files ?? [])]);
      }}
      class={`flex flex-wrap items-center justify-center gap-3 rounded-xl border-2 border-dashed px-4 py-6 text-sm transition-colors ${
        dragging()
          ? "border-indigo-400 bg-indigo-50 dark:bg-indigo-950"
          : "border-slate-300 dark:border-slate-700"
      }`}
    >
      <Show
        when={busy()}
        fallback={<span class="text-muted">Drop files here or paste them, or</span>}
      >
        {(message) => (
          <span role="status" class="text-muted">
            {message()}
          </span>
        )}
      </Show>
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
      <Button variant="solid" disabled={busy() !== null} onClick={() => input?.click()}>
        Choose files
      </Button>
      <Popover open={urlOpen()} onOpenChange={setUrlOpen}>
        <PopoverTrigger>Import from URL</PopoverTrigger>
        <PopoverContent class="w-96">
          <form
            class="flex flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              void submitUrl();
            }}
          >
            <PopoverTitle class="text-sm font-semibold">Import from URL</PopoverTitle>
            <TextField
              label="File URL"
              type="url"
              placeholder="https://example.com/photo.jpg"
              value={url()}
              error={urlError() ?? undefined}
              onValueChange={setUrl}
            />
            <div class="flex justify-end">
              <Button type="submit" variant="solid" disabled={busy() !== null || !url().trim()}>
                Import
              </Button>
            </div>
          </form>
        </PopoverContent>
      </Popover>
    </section>
  );
}
