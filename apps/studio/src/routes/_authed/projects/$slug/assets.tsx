import { createFileRoute } from "@tanstack/solid-router";
import { Icon, Page, PageHeader } from "@tessera-cms/ui";
import { createSignal, Loading, Show } from "solid-js";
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
import { FolderTree, useFolders } from "~/components/assets/FolderTree";
import { createLibraryFilters, type FolderFilter } from "~/components/assets/filters";
import { SavedSearches } from "~/components/assets/SavedSearches";
import { TagFilter } from "~/components/assets/Tags";
import { t } from "~/i18n";
import type { Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  /** The asset open in the detail sheet. */
  asset: z.string().optional().catch(undefined),
  /** The folder shown: a folder id, or "root" for files outside folders; all without. */
  folder: z.string().optional().catch(undefined),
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
  const [foldersOpen, setFoldersOpen] = createSignal(false);
  const folders = useFolders();
  const checkedAssets = () => Object.values(checked());
  const uploadFolder = () => {
    const current = folder();
    return current === "all" || current === "root" ? undefined : current;
  };

  const page = () => (
    <Page width="full">
      <PageHeader
        title={t("common.assets")}
        description={
          <>
            {t("assets.imagesVideosAndDocumentsFor", { name: workspace().project.name })}{" "}
            <Show when={canUpload()}>{t("assets.dropOrPasteFilesAnywhereOn")}</Show>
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
      <div class="grid items-start gap-4 lg:grid-cols-[13.5rem_minmax(0,1fr)] lg:gap-6">
        {/* Below lg the folders fold into a disclosure above the library, which keeps its width. */}
        <aside class="lg:sticky lg:top-16">
          <button
            type="button"
            aria-expanded={foldersOpen() ? "true" : "false"}
            aria-controls="asset-folders"
            class="flex h-8 w-full items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-[0.8125rem] shadow-xs transition-colors hover:bg-canvas lg:hidden"
            onClick={() => setFoldersOpen(!foldersOpen())}
          >
            <Icon name="folder" class="size-4 shrink-0 text-muted" />
            <span class="text-muted">{t("common.folder")}</span>
            <Loading fallback={<span class="flex-1" />}>
              <span class="min-w-0 flex-1 truncate text-start font-medium">
                {folder() === "all"
                  ? t("assets.allAssets")
                  : folder() === "root"
                    ? t("common.unfiled")
                    : (folders.data.find((row) => row._id === folder())?.name ??
                      t("common.folder"))}
              </span>
            </Loading>
            <Icon
              name="chevronDown"
              class={`size-3.5 shrink-0 text-muted transition-transform ${foldersOpen() ? "rotate-180" : ""}`}
            />
          </button>
          <div id="asset-folders" class={`${foldersOpen() ? "mt-2" : "hidden"} lg:mt-0 lg:block`}>
            <FolderTree
              value={folder()}
              onChange={(next) => {
                setFolder(next);
                setFoldersOpen(false);
              }}
            />
          </div>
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
                <UploadButton label={t("assets.uploadFiles")} variant="outline" />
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
        <AssetDropTarget label={t("assets.assetLibrary")} overlay class="min-h-[calc(100svh-4rem)]">
          {page()}
        </AssetDropTarget>
      </AssetUploads>
    </Show>
  );
}
