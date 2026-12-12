import { createFileRoute } from "@tanstack/solid-router";
import type { ModelDef } from "@tessera-cms/core";
import { Button, Icon } from "@tessera-cms/ui";
import { createEffect, createMemo, createSignal, For, Loading, onSettled, Show } from "solid-js";
import { z } from "zod";
import { FieldCommentButton } from "~/components/entries/CommentsPanel";
import {
  EntryEditor,
  EntryLoader,
  type EntryView,
  entryTitle,
  NewEntryLoader,
} from "~/components/entries/EntryEditor";
import {
  type EntryPanel,
  EntrySidebar,
  EntrySidebarSkeleton,
} from "~/components/entries/EntrySidebar";
import { FavoriteButton } from "~/components/entries/FavoriteButton";
import { PreviewDrawer } from "~/components/preview/PreviewDrawer";
import { createVisualEditingLink } from "~/components/preview/visualEditing";
import { t } from "~/i18n";
import type { Id } from "~/lib/convex";
import { rememberEntry } from "~/lib/recent";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  locale: z.string().optional().catch(undefined),
  /** Shows the frontend's preview in a sheet below the editor. */
  preview: z.boolean().optional().catch(undefined),
  /** The locale shown beside the fields for side-by-side editing. */
  compare: z.string().optional().catch(undefined),
  /** A field to focus once the entry opens: from a preview click or a Content Link URL. */
  focus: z.string().optional().catch(undefined),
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
  // The entry a new-entry editor here created (`key` names that editor), in its locale.
  const [created, setCreated] = createSignal<{
    id: Id<"entries">;
    locale: string;
    key: object;
  } | null>(null);
  /**
   * The new-entry editor shown: a fresh one (a new `key`) whenever the URL opens /new, kept
   * while its first save moves the URL to the entry it created, so focus and typing survive.
   * Null for any other entry, or the created one in another locale: those load afresh.
   */
  const newEditor = createMemo<{ key: object; at: string } | null>((previous) => {
    const at = params().entryId;
    if (at === "new") return previous?.at === "new" ? previous : { key: {}, at };
    const own = created();
    return previous && own?.key === previous.key && own.id === at && own.locale === locale()
      ? { key: previous.key, at }
      : null;
  });

  return (
    <Show
      when={model()}
      fallback={<p class="p-6 text-sm text-muted">{t("entryPage.thisModelDoesntExist")}</p>}
    >
      {(current) => (
        <Show
          when={newEditor()}
          fallback={
            <EntryLoader entryId={params().entryId as Id<"entries">} locale={locale()} withAside>
              {(entry, loaded) => (
                <EntryPageEditor model={current()} entry={entry} locale={loaded} />
              )}
            </EntryLoader>
          }
        >
          {(editor) => (
            <For each={[editor().key]}>
              {(key) => (
                <NewEntryLoader
                  entryId={created()?.key === key ? (created()?.id ?? null) : null}
                  locale={locale()}
                >
                  {(entry) => (
                    <EntryPageEditor
                      model={current()}
                      entry={entry()}
                      locale={locale()}
                      onCreated={(id) => setCreated({ id, locale: locale(), key })}
                    />
                  )}
                </NewEntryLoader>
              )}
            </For>
          )}
        </Show>
      )}
    </Show>
  );
}

/** The editor as a page: the preview, the side column, and URL-driven state. */
function EntryPageEditor(props: {
  model: ModelDef;
  entry: EntryView | null;
  locale: string;
  /** A new entry was created: called before the URL moves to it. */
  onCreated?: (entryId: Id<"entries">) => void;
}) {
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
              // A boundary of their own: they appear while editing once a new entry is created,
              // and mustn't send the page to its loading state while they load.
              <Loading fallback={null}>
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
              </Loading>
            )}
          </Show>
        }
        aside={
          <Show when={props.entry}>
            {(entry) => (
              <Loading fallback={<EntrySidebarSkeleton />}>
                <EntrySidebar
                  entry={entry()}
                  model={props.model}
                  panel={panel()}
                  onPanelChange={setPanel}
                  field={commentField()}
                  onFieldChange={setCommentField}
                />
              </Loading>
            )}
          </Show>
        }
        onCreated={(entryId) => {
          props.onCreated?.(entryId);
          return navigate({
            to: "/projects/$slug/content/$modelApiId/$entryId",
            params: { ...params(), entryId },
            search: (prev) => prev,
            replace: true,
          });
        }}
        fieldAddon={(field) => (
          <Show when={props.entry}>
            {(entry) => (
              <Loading fallback={null}>
                <FieldCommentButton
                  entryId={entry().id}
                  field={field}
                  onOpen={(apiId) => {
                    setCommentField(apiId);
                    setPanel("comments");
                  }}
                />
              </Loading>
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
