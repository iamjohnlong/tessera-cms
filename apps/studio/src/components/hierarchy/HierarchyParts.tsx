import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import type { ModelDef } from "@tessera/core";
import { Button, Card, Icon, IconButton } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import type { EntryView } from "~/components/entries/EntryEditor";
import { EntryPicker } from "~/components/entries/EntryPicker";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Hierarchies in the entry editor (MOD-16, docs/TAXONOMIES.md): breadcrumbs under the title,
 * and a sidebar card to change the parent and copy the entry's path.
 */

/** Past the last sibling: the backend clamps a move's index, so this appends. */
export const LAST = 1_000_000;

/** The entry's ancestors as links, root first; "Top level" when it has none. */
export function HierarchyCrumbs(props: {
  entryId: Id<"entries">;
  model: ModelDef;
  locale: string;
}) {
  const workspace = useWorkspace();
  const crumbs = useQuery(() =>
    convexQuery(api.hierarchy.breadcrumbs, { entryId: props.entryId, locale: props.locale }),
  );
  const ancestors = () => (crumbs.isSuccess ? (crumbs.data?.ancestors ?? []) : []);
  return (
    <Show when={crumbs.isSuccess}>
      <nav
        aria-label="Entry breadcrumbs"
        class="flex min-w-0 items-center gap-1 text-xs text-muted"
      >
        <Icon name="gitBranch" class="size-3 shrink-0" />
        <Show when={ancestors().length > 0} fallback={<span>Top level</span>}>
          <ol class="m-0 flex min-w-0 list-none items-center gap-1 p-0">
            <For each={ancestors()}>
              {(ancestor) => (
                <li class="flex min-w-0 items-center gap-1">
                  <Link
                    to="/projects/$slug/content/$modelApiId/$entryId"
                    params={{
                      slug: workspace().project.slug,
                      modelApiId: props.model.apiId,
                      entryId: ancestor.id,
                    }}
                    search={{ env: workspace().environment.apiId, locale: props.locale }}
                    class="max-w-40 truncate hover:text-ink hover:underline"
                  >
                    {ancestor.title ?? "Untitled"}
                  </Link>
                  <span aria-hidden="true">›</span>
                </li>
              )}
            </For>
          </ol>
        </Show>
      </nav>
    </Show>
  );
}

/**
 * The entry's place in its model's tree: its parent (changed through a picker of the same
 * model's entries, leaving out the entry and those below it) and its path, from the slugs of
 * its ancestors and its own.
 */
export function HierarchyCard(props: { entry: EntryView; model: ModelDef }) {
  const workspace = useWorkspace();
  const move = useConvexMutation(api.hierarchy.move);
  const [picking, setPicking] = createSignal(false);
  const [moving, setMoving] = createSignal(false);
  const crumbs = useQuery(() =>
    convexQuery(api.hierarchy.breadcrumbs, { entryId: props.entry.id, locale: props.entry.locale }),
  );
  const descendants = useQuery(() =>
    convexQuery(api.hierarchy.descendants, { entryId: props.entry.id }),
  );
  const parent = () => (crumbs.isSuccess ? crumbs.data?.ancestors.at(-1) : undefined);
  const path = () => props.entry.hierarchy?.path ?? null;

  const moveTo = async (parentId: Id<"entries"> | null) => {
    setMoving(true);
    try {
      await move({ entryId: props.entry.id, parentId, index: LAST });
      toast(parentId ? "Moved under a new parent" : "Moved to the top level");
    } catch (error) {
      toast("Couldn't move the entry", { description: toAppError(error).message });
    } finally {
      setMoving(false);
    }
  };

  return (
    <Card title="Hierarchy">
      <dl class="m-0 grid grid-cols-[3.5rem_minmax(0,1fr)] items-center gap-x-3 gap-y-3 text-[0.8125rem]">
        <dt class="text-muted">Parent</dt>
        <dd class="m-0 flex min-w-0 items-center gap-1.5">
          <Show when={parent()} fallback={<span class="min-w-0 flex-1 text-muted">Top level</span>}>
            {(current) => (
              <Link
                to="/projects/$slug/content/$modelApiId/$entryId"
                params={{
                  slug: workspace().project.slug,
                  modelApiId: props.model.apiId,
                  entryId: current().id,
                }}
                search={{ env: workspace().environment.apiId, locale: props.entry.locale }}
                class="min-w-0 flex-1 truncate font-medium hover:underline"
              >
                {current().title ?? "Untitled"}
              </Link>
            )}
          </Show>
          <Button size="sm" disabled={moving()} onClick={() => setPicking(true)}>
            Change
          </Button>
          <Show when={parent()}>
            <IconButton
              icon="x"
              variant="ghost"
              size="sm"
              label="Move to the top level"
              disabled={moving()}
              onClick={() => void moveTo(null)}
            />
          </Show>
        </dd>
        <dt class="text-muted">Path</dt>
        <dd class="m-0 flex min-w-0 items-center gap-1">
          <Show
            when={path()}
            fallback={
              <span class="text-xs text-muted">
                {props.model.fields.some((field) => field.type === "slug" && !field.list)
                  ? "Needs a slug here and on every parent"
                  : "Add a slug field to build paths"}
              </span>
            }
          >
            {(current) => (
              <>
                <code class="min-w-0 truncate font-mono text-xs" title={current()}>
                  {current()}
                </code>
                <IconButton
                  icon="copy"
                  variant="ghost"
                  size="sm"
                  label="Copy path"
                  onClick={() =>
                    void navigator.clipboard
                      .writeText(current())
                      .then(() => toast("Path copied", { description: current() }))
                  }
                />
              </>
            )}
          </Show>
        </dd>
      </dl>
      <EntryPicker
        open={picking()}
        onOpenChange={setPicking}
        title={`Choose a parent for this ${props.model.displayName}`}
        modelIds={[props.model.id]}
        locale={props.entry.locale}
        multiple={false}
        excludeIds={[
          props.entry.id,
          ...(parent() ? [parent()?.id ?? props.entry.id] : []),
          ...(descendants.isSuccess ? descendants.data : []),
        ]}
        onPick={(ids) => {
          const [parentId] = ids;
          if (parentId) void moveTo(parentId);
        }}
      />
    </Card>
  );
}
