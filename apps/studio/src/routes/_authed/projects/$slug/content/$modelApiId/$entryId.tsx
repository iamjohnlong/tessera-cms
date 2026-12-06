import { createFileRoute, Link } from "@tanstack/solid-router";
import type { ModelDef } from "@tessera/core";
import { Button } from "@tessera/ui";
import { createEffect, Show } from "solid-js";
import { z } from "zod";
import {
  EntryEditor,
  EntryHistory,
  EntryLoader,
  type EntryView,
  entryTitle,
} from "~/components/entries/EntryEditor";
import { FavoriteButton } from "~/components/entries/FavoriteButton";
import { PreviewDrawer } from "~/components/preview/PreviewDrawer";
import type { Id } from "~/lib/convex";
import { rememberEntry } from "~/lib/recent";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  locale: z.string().optional(),
  /** Shows the frontend's preview in a sheet below the editor. */
  preview: z.boolean().optional(),
});

export const Route = createFileRoute("/_authed/projects/$slug/content/$modelApiId/$entryId")({
  ssr: false,
  validateSearch: searchSchema,
  component: EntryPage,
});

function EntryPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const model = () =>
    workspace().snapshot.models.find((candidate) => candidate.apiId === params().modelApiId);
  const locale = () => search().locale ?? workspace().environment.defaultLocale;

  return (
    <Show when={model()} fallback={<p class="p-6 text-sm text-muted">This model doesn't exist.</p>}>
      {(current) => (
        <Show
          when={params().entryId !== "new"}
          fallback={<EntryPageEditor model={current()} entry={null} locale={locale()} />}
        >
          <EntryLoader entryId={params().entryId as Id<"entries">} locale={locale()}>
            {(entry) => <EntryPageEditor model={current()} entry={entry} locale={entry.locale} />}
          </EntryLoader>
        </Show>
      )}
    </Show>
  );
}

/** The editor as a page: a link back to the list, the preview, versions, and URL-driven state. */
function EntryPageEditor(props: { model: ModelDef; entry: EntryView | null; locale: string }) {
  const workspace = useWorkspace();
  // Opened entries lead the command menu's recent list on this device.
  createEffect(
    () => props.entry?.id,
    (entryId) => {
      if (entryId) rememberEntry(workspace().environment._id, entryId);
    },
  );
  const params = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const previewOpen = () => search().preview === true && props.entry !== null;
  const toList = () =>
    navigate({
      to: "/projects/$slug/content/$modelApiId",
      params: { slug: params().slug, modelApiId: params().modelApiId },
      search: (prev) => ({ env: prev.env ?? "main" }),
    });

  return (
    // While the preview sheet is open the page scrolls far enough to bring every field above it.
    <div class={`flex items-start gap-6 p-6 ${previewOpen() ? "pb-[55dvh]" : ""}`}>
      <EntryEditor
        model={props.model}
        entry={props.entry}
        locale={props.locale}
        breadcrumb={
          <>
            <Link
              to="/projects/$slug/content/$modelApiId"
              params={{ slug: params().slug, modelApiId: params().modelApiId }}
              search={(prev) => ({ env: prev.env ?? "main" })}
              class="text-sm text-muted hover:underline"
            >
              {props.model.displayName}
            </Link>
            <span class="text-muted">/</span>
          </>
        }
        actions={
          <Show
            when={props.entry}
            fallback={
              <Button variant="outline" disabled title="Save the entry to preview it">
                Preview
              </Button>
            }
          >
            {(entry) => (
              <>
                <FavoriteButton entryId={entry().id} />
                <PreviewDrawer
                  model={props.model}
                  entry={entry()}
                  locale={props.locale}
                  title={entryTitle(props.model, entry().data)}
                  open={previewOpen()}
                  onOpenChange={(open) =>
                    void navigate({
                      search: (prev) => ({ ...prev, preview: open ? true : undefined }),
                      replace: true,
                    })
                  }
                />
              </>
            )}
          </Show>
        }
        onCreated={(entryId) =>
          navigate({
            to: "/projects/$slug/content/$modelApiId/$entryId",
            params: { ...params(), entryId },
            search: (prev) => prev,
            replace: true,
          })
        }
        onDeleted={toList}
        onLocaleChange={(locale) => void navigate({ search: (prev) => ({ ...prev, locale }) })}
      />
      <Show when={props.entry}>{(entry) => <EntryHistory entryId={entry().id} />}</Show>
    </div>
  );
}
