import { createFileRoute } from "@tanstack/solid-router";
import { Show } from "solid-js";
import { z } from "zod";
import { AssetDetail } from "~/components/assets/AssetDetail";
import { AssetLibrary } from "~/components/assets/AssetLibrary";
import { AssetUpload } from "~/components/assets/AssetUpload";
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

  return (
    <div class="flex flex-col gap-6 p-6">
      <div>
        <h1 class="text-xl font-semibold">Assets</h1>
        <p class="text-sm text-muted">
          Images, videos and documents for {workspace().project.name}. Files already in the library
          aren't stored twice.
        </p>
      </div>
      <Show when={workspace().permissions.includes("content:create")}>
        <AssetUpload onUploaded={(ids) => ids.length === 1 && open(ids[0])} />
      </Show>
      <AssetLibrary onChoose={(asset) => open(asset._id)} />
      <AssetDetail
        assetId={(search().asset as Id<"assets"> | undefined) ?? null}
        onOpenChange={(isOpen) => {
          if (!isOpen) open(undefined);
        }}
      />
    </div>
  );
}
