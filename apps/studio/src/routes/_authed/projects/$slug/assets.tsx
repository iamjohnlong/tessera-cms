import { createFileRoute } from "@tanstack/solid-router";
import { Page, PageHeader } from "@tessera/ui";
import { createSignal, Show } from "solid-js";
import { z } from "zod";
import { AssetDetail } from "~/components/assets/AssetDetail";
import { AssetLibrary } from "~/components/assets/AssetLibrary";
import type { AssetView } from "~/components/assets/AssetThumb";
import {
  AssetDropTarget,
  AssetUploads,
  ImportFromUrlButton,
  UploadButton,
  UploadStatus,
} from "~/components/assets/AssetUpload";
import { BulkActions } from "~/components/assets/BulkActions";
import { DateFilter } from "~/components/assets/DateFilter";
import { FolderTree } from "~/components/assets/FolderTree";
import { createLibraryFilters, type FolderFilter } from "~/components/assets/filters";
import { SavedSearches } from "~/components/assets/SavedSearches";
import { TagFilter } from "~/components/assets/Tags";
import type { Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  /** The asset open in the detail sheet. */
  asset: z.string().optional(),
  /** The folder shown: a folder id, or "root" for files outside folders; all without. */
  folder: z.string().optional(),
});

export const Route = createFileRoute("/_authed/projects/$slug/assets")({
  ssr: false,
  validateSearch: searchSchema,
  component: AssetsPage,
});

function AssetsPage() {
  const workspace = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const open = (assetId: string | undefined) =>
    void navigate({ search: (prev) => ({ ...prev, asset: assetId }) });
  const canUpload = () => workspace().permissions.includes("content:create");
  const folder = (): FolderFilter => (search().folder as FolderFilter | undefined) ?? "all";
  const setFolder = (next: FolderFilter) =>
    void navigate({ search: (prev) => ({ ...prev, folder: next === "all" ? undefined : next }) });
  const filters = createLibraryFilters({ folder, setFolder });
  /** Ticked assets for bulk actions, by id. */
  const [checked, setChecked] = createSignal<Record<string, AssetView>>({});
  const checkedAssets = () => Object.values(checked());
  const uploadFolder = () => {
    const current = folder();
    return current === "all" || current === "root" ? undefined : current;
  };

  const page = () => (
    <Page width="full">
      <PageHeader
        title="Assets"
        description={
          <>
            Images, videos and documents for {workspace().project.name}.{" "}
            <Show when={canUpload()}>
              Drop or paste files anywhere on this page; they go into the folder you're in.
            </Show>
          </>
        }
        meta={
          <Show when={canUpload()}>
            <UploadStatus class="text-xs text-muted" />
          </Show>
        }
        actions={
          <Show when={canUpload()}>
            <ImportFromUrlButton />
            <UploadButton />
          </Show>
        }
      />
      <div class="grid items-start gap-6 md:grid-cols-[13.5rem_minmax(0,1fr)]">
        <aside class="md:sticky md:top-16">
          <FolderTree value={folder()} onChange={setFolder} />
        </aside>
        <div class="flex min-w-0 flex-col gap-3">
          <Show when={checkedAssets().length > 0}>
            <BulkActions assets={checkedAssets()} onClear={() => setChecked({})} />
          </Show>
          <AssetLibrary
            filters={filters}
            onChoose={(asset) => open(asset._id)}
            checked={Object.keys(checked())}
            onCheck={(assets, on) =>
              setChecked((current) => {
                const next = { ...current };
                for (const asset of assets) {
                  if (on) next[asset._id] = asset;
                  else delete next[asset._id];
                }
                return next;
              })
            }
            toolbar={
              <>
                <TagFilter value={filters.tags()} onChange={filters.setTags} />
                <DateFilter filters={filters} />
                <SavedSearches filters={filters} />
              </>
            }
            emptyAction={
              <Show when={canUpload()}>
                <UploadButton label="Upload files" variant="outline" />
              </Show>
            }
          />
        </div>
      </div>
      <AssetDetail
        assetId={(search().asset as Id<"assets"> | undefined) ?? null}
        onOpenChange={(isOpen) => {
          if (!isOpen) open(undefined);
        }}
      />
    </Page>
  );

  return (
    <Show when={canUpload()} fallback={page()}>
      <AssetUploads
        folderId={uploadFolder()}
        onUploaded={(ids) => ids.length === 1 && open(ids[0])}
      >
        <AssetDropTarget label="Asset library" overlay class="min-h-[calc(100svh-4rem)]">
          {page()}
        </AssetDropTarget>
      </AssetUploads>
    </Show>
  );
}
