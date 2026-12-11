import { createFileRoute } from "@tanstack/solid-router";
import type { ModelDef } from "@tessera/core";
import { Button, Icon } from "@tessera/ui";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { z } from "zod";
import { FieldCommentButton } from "~/components/entries/CommentsPanel";
import {
  EntryEditor,
  EntryLoader,
  type EntryView,
  entryTitle,
} from "~/components/entries/EntryEditor";
import { type EntryPanel, EntrySidebar } from "~/components/entries/EntrySidebar";
import { FavoriteButton } from "~/components/entries/FavoriteButton";
import { PreviewDrawer } from "~/components/preview/PreviewDrawer";
import { createVisualEditingLink } from "~/components/preview/visualEditing";
import { t } from "~/i18n";
import type { Id } from "~/lib/convex";
import { rememberEntry } from "~/lib/recent";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  locale: z.string().optional(),
  /** Shows the frontend's preview in a sheet below the editor. */
  preview: z.boolean().optional(),
  /** The locale shown beside the fields for side-by-side editing. */
  compare: z.string().optional(),
  /** A field to focus once the entry opens: from a preview click or a Content Link URL. */
  focus: z.string().optional(),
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
    <Show
      when={model()}
      fallback={<p class="p-6 text-sm text-muted">{t("entryPage.thisModelDoesntExist")}</p>}
    >
      {(current) => (
        <Show
          when={params().entryId !== "new"}
          fallback={<EntryPageEditor model={current()} entry={null} locale={locale()} />}
        >
          <EntryLoader entryId={params().entryId as Id<"entries">} locale={locale()}>
            {(entry, loaded) => <EntryPageEditor model={current()} entry={entry} locale={loaded} />}
          </EntryLoader>
        </Show>
      )}
    </Show>
  );
}

/** The editor as a page: the preview, the side column, and URL-driven state. */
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
  const [panel, setPanel] = createSignal<EntryPanel>("comments");
  const [commentField, setCommentField] = createSignal<string | null>(null);
  const previewOpen = () => search().preview === true && props.entry !== null;
  // Visual editing (components/preview/visualEditing.ts): the preview and the editor, linked.
  const visual = createVisualEditingLink();
  onSettled(() => {
    const path = search().focus;
    if (!path) return;
    visual.focusWhenReady(path);
    void navigate({ search: (prev) => ({ ...prev, focus: undefined }), replace: true });
  });

  return (
    // While the preview sheet is open the page scrolls far enough to bring every field above it.
    <div class={previewOpen() ? "pb-[55dvh]" : ""}>
      <EntryEditor
        model={props.model}
        entry={props.entry}
        locale={props.locale}
        visualEditing={visual}
        actions={
          <Show
            when={props.entry}
            fallback={
              <Button
                disabled
                aria-label={t("common.preview")}
                title={t("entryPage.saveTheEntryToPreviewIt")}
                class="@max-2xl/editor:px-2"
              >
                <Icon name="eye" />
                <span class="@max-2xl/editor:hidden">{t("common.preview")}</span>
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
                  visual={visual}
                  onOpenEntry={(target) =>
                    void navigate({
                      to: "/projects/$slug/content/$modelApiId/$entryId",
                      params: {
                        slug: params().slug,
                        modelApiId: target.model,
                        entryId: target.entry,
                      },
                      search: (prev) => ({
                        ...prev,
                        locale: target.locale,
                        preview: true,
                        focus: target.path,
                      }),
                    })
                  }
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
        aside={
          <Show when={props.entry}>
            {(entry) => (
              <EntrySidebar
                entry={entry()}
                model={props.model}
                panel={panel()}
                onPanelChange={setPanel}
                field={commentField()}
                onFieldChange={setCommentField}
              />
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
        fieldAddon={(field) => (
          <Show when={props.entry}>
            {(entry) => (
              <FieldCommentButton
                entryId={entry().id}
                field={field}
                onOpen={(apiId) => {
                  setCommentField(apiId);
                  setPanel("comments");
                }}
              />
            )}
          </Show>
        )}
        onDeleted={() =>
          navigate({
            to: "/projects/$slug/content/$modelApiId",
            params: { slug: params().slug, modelApiId: params().modelApiId },
            search: (prev) => ({ env: prev.env ?? "main" }),
          })
        }
        onLocaleChange={(locale) => void navigate({ search: (prev) => ({ ...prev, locale }) })}
        compareLocale={search().compare}
        onCompareChange={(compare) =>
          void navigate({ search: (prev) => ({ ...prev, compare }), replace: true })
        }
      />
    </div>
  );
}
