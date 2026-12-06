import { createFileRoute, Link } from "@tanstack/solid-router";
import { Badge } from "@tessera/ui";
import { For, Match, Show, Switch } from "solid-js";
import { z } from "zod";
import { EnumerationDetail, EnumerationDrawer } from "~/components/schema/EnumerationPanel";
import { KIND_LABELS } from "~/components/schema/labels";
import { ModelDetail, ModelDrawer } from "~/components/schema/ModelPanel";
import { ProposedChanges } from "~/components/schema/ProposedChanges";
import { SchemaEditProvider } from "~/components/schema/schemaEdit";
import { useWorkspace } from "~/lib/workspace";

/** `model` or `enum` selects what the main panel shows; the first model by default. */
const searchSchema = z.object({ model: z.string().optional(), enum: z.string().optional() });

export const Route = createFileRoute("/_authed/projects/$slug/schema")({
  ssr: false,
  validateSearch: searchSchema,
  component: SchemaPage,
});

const ITEM_CLASS =
  "flex items-center justify-between rounded px-2 py-1 text-sm hover:bg-slate-100 aria-[current=page]:bg-slate-100 aria-[current=page]:font-medium dark:hover:bg-slate-800";

function SchemaPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const models = () => workspace().snapshot.models;
  const enumerations = () => workspace().snapshot.enumerations;
  const selectedEnumeration = () => enumerations().find((e) => e.id === search().enum);
  const selectedModel = () =>
    selectedEnumeration()
      ? undefined
      : (models().find((model) => model.id === search().model) ?? models()[0]);

  return (
    <SchemaEditProvider>
      <div class="flex min-h-full">
        <div class="flex w-72 shrink-0 flex-col gap-4 border-r border-line p-4">
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Models</h2>
            <Show when={workspace().permissions.includes("schema:write")}>
              <ModelDrawer />
            </Show>
          </div>
          <ul class="flex flex-col gap-1" aria-label="Models">
            <For each={models()} fallback={<li class="text-xs text-muted">No models yet.</li>}>
              {(model) => (
                <li>
                  <Link
                    to="/projects/$slug/schema"
                    params={{ slug: params().slug }}
                    search={(prev) => ({ ...prev, model: model.id, enum: undefined })}
                    class={ITEM_CLASS}
                    aria-current={selectedModel()?.id === model.id ? "page" : undefined}
                  >
                    <span>{model.displayName}</span>
                    <Badge>{KIND_LABELS[model.kind]}</Badge>
                  </Link>
                </li>
              )}
            </For>
          </ul>
          <div class="flex items-center justify-between">
            <h2 class="text-sm font-semibold">Enumerations</h2>
            <Show when={workspace().permissions.includes("schema:write")}>
              <EnumerationDrawer />
            </Show>
          </div>
          <ul class="flex flex-col gap-1" aria-label="Enumerations">
            <For
              each={enumerations()}
              fallback={<li class="text-xs text-muted">No enumerations yet.</li>}
            >
              {(enumeration) => (
                <li>
                  <Link
                    to="/projects/$slug/schema"
                    params={{ slug: params().slug }}
                    search={(prev) => ({ ...prev, enum: enumeration.id, model: undefined })}
                    class={ITEM_CLASS}
                    aria-current={selectedEnumeration()?.id === enumeration.id ? "page" : undefined}
                  >
                    <span>{enumeration.displayName}</span>
                    <span class="text-xs text-muted">{enumeration.values.length} values</span>
                  </Link>
                </li>
              )}
            </For>
          </ul>
        </div>
        <div class="min-w-0 flex-1 p-6">
          <Show when={workspace().permissions.includes("schema:write")}>
            <ProposedChanges />
          </Show>
          <Switch
            fallback={<p class="text-sm text-muted">Add a model to start shaping your content.</p>}
          >
            <Match when={selectedEnumeration()}>
              {(enumeration) => <EnumerationDetail enumeration={enumeration()} />}
            </Match>
            <Match when={selectedModel()}>{(model) => <ModelDetail model={model()} />}</Match>
          </Switch>
        </div>
      </div>
    </SchemaEditProvider>
  );
}
