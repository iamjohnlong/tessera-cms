import { createFileRoute } from "@tanstack/solid-router";
import { Page, PageHeader } from "@tessera/ui";
import { Show } from "solid-js";
import { z } from "zod";
import { AssetDetail } from "~/components/assets/AssetDetail";
import { AssetLibrary } from "~/components/assets/AssetLibrary";
import {
  AssetDropTarget,
  AssetUploads,
  ImportFromUrlButton,
  UploadButton,
  UploadStatus,
} from "~/components/assets/AssetUpload";
import type { Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  /** The asset open in the detail sheet. */
  asset: z.string().optional(),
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

  const page = () => (
    <Page width="wide">
      <PageHeader
        title="Assets"
        description={
          <>
            Images, videos and documents for {workspace().project.name}.{" "}
            <Show when={canUpload()}>
              Drop or paste files anywhere on this page; files already in the library aren't stored
              twice.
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
      <AssetLibrary
        onChoose={(asset) => open(asset._id)}
        emptyAction={
          <Show when={canUpload()}>
            <UploadButton label="Upload files" variant="outline" />
          </Show>
        }
      />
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
      <AssetUploads onUploaded={(ids) => ids.length === 1 && open(ids[0])}>
        <AssetDropTarget label="Asset library" overlay class="min-h-[calc(100svh-4rem)]">
          {page()}
        </AssetDropTarget>
      </AssetUploads>
    </Show>
  );
}
