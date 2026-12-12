import { createFileRoute, Link, useNavigate } from "@tanstack/solid-router";
import type { ModelKind } from "@tessera-cms/core";
import { Card, EmptyState, Icon, type IconName, Page } from "@tessera-cms/ui";
import { Input } from "@ui-sdk/solid/input";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { createEffect, createSignal, For, Match, Show, Switch } from "solid-js";
import { z } from "zod";
import { EnumerationDetail, EnumerationDrawer } from "~/components/schema/EnumerationPanel";
import { ImportSchemaDrawer } from "~/components/schema/ImportSchema";
import { KIND_META } from "~/components/schema/labels";
import { ModelDetail, ModelDrawer } from "~/components/schema/ModelPanel";
import { ProposedChanges } from "~/components/schema/ProposedChanges";
import { SchemaGraph } from "~/components/schema/SchemaGraph";
import { SchemaHealth } from "~/components/schema/SchemaHealth";
import { SchemaEditProvider } from "~/components/schema/schemaEdit";
import { TaxonomyDetail, TaxonomyDrawer, TermCount } from "~/components/taxonomies/TaxonomyPanel";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { useWorkspace } from "~/lib/workspace";

/**
 * `model` or `enum` selects what the main panel shows; the first model by default. `view=graph`
 * shows the relationship graph instead.
 */
const searchSchema = z.object({
  model: z.string().optional().catch(undefined),
  enum: z.string().optional().catch(undefined),
  /** A taxonomy (MOD-07); shown when neither `model` nor `enum` is set. */
  taxonomy: z.string().optional().catch(undefined),
  view: z.enum(["graph"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/projects/$slug/schema")({
  ssr: false,
  validateSearch: searchSchema,
  component: SchemaPage,
});

const KINDS: ModelKind[] = ["model", "component", "singleton"];

/** One item in the schema list: icon, name and a muted count; the selected one is raised. */
function ItemContent(props: { icon: IconName; name: string; count: number; selected: boolean }) {
  return (
    <>
      <Icon
        name={props.icon}
        class={`size-4 shrink-0 ${props.selected ? "text-brand" : "text-zinc-400 dark:text-zinc-500"}`}
      />
      <span class="min-w-0 flex-1 truncate">{props.name}</span>
      <span class="text-xs text-muted tabular-nums">{props.count}</span>
    </>
  );
}

const ITEM_CLASS =
  "flex h-8 items-center gap-2.5 rounded-md px-2 text-[0.8125rem] text-zinc-700 transition-colors hover:bg-zinc-200/50 dark:text-zinc-300 dark:hover:bg-white/5 aria-[current=page]:bg-surface aria-[current=page]:font-medium aria-[current=page]:text-ink aria-[current=page]:shadow-sm aria-[current=page]:ring-1 aria-[current=page]:ring-line dark:aria-[current=page]:bg-zinc-800/80 dark:aria-[current=page]:ring-white/5";

function SchemaPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const navigate = useNavigate({ from: "/projects/$slug/schema" });
  const graph = () => search().view === "graph";
  const [query, setQuery] = createSignal("");
  const canEdit = () => workspace().permissions.includes("schema:write");
  const models = () => workspace().snapshot.models;
  const enumerations = () => workspace().snapshot.enumerations;
  const selectedEnumeration = () => enumerations().find((e) => e.id === search().enum);
  const taxonomies = () => workspace().snapshot.taxonomies ?? [];
  const selectedTaxonomy = () =>
    search().model || search().enum
      ? undefined
      : taxonomies().find((taxonomy) => taxonomy.id === search().taxonomy);
  const selectedModel = () =>
    selectedEnumeration() || selectedTaxonomy()
      ? undefined
      : (models().find((model) => model.id === search().model) ?? models()[0]);
  const matches = (item: { displayName: string; apiId: string }) => {
    const needle = query().trim().toLowerCase();
    return (
      !needle ||
      item.displayName.toLowerCase().includes(needle) ||
      item.apiId.toLowerCase().includes(needle)
    );
  };
  const shownEnumerations = () => enumerations().filter(matches);
  const shownTaxonomies = () => taxonomies().filter(matches);
  const nothingMatches = () =>
    query().trim() !== "" &&
    !models().some(matches) &&
    shownEnumerations().length === 0 &&
    shownTaxonomies().length === 0;
  // Below lg the list folds away under a toggle; choosing an item folds it again.
  const [listOpen, setListOpen] = createSignal(false);
  createEffect(
    () => [search().model, search().enum, search().taxonomy, search().view],
    () => {
      setListOpen(false);
    },
  );
  const selectedName = () =>
    graph()
      ? t("schema.graph")
      : (selectedEnumeration()?.displayName ??
        selectedTaxonomy()?.displayName ??
        selectedModel()?.displayName ??
        t("common.schema"));

  return (
    <SchemaEditProvider>
      {/* The list runs the page's height beside the model (no scroller of its own); below lg it
          sits above the model, folded under a toggle. */}
      <div class="flex min-h-full flex-col lg:flex-row">
        <aside class="flex w-full shrink-0 flex-col border-b border-line bg-canvas/50 lg:w-64 lg:border-e lg:border-b-0 xl:w-72 dark:bg-white/[0.015]">
          <div class="flex flex-col gap-2 p-3 pb-2">
            <SegmentedControl<"list" | "graph">
              aria-label={t("schema.schemaView")}
              class="w-full"
              value={graph() ? "graph" : "list"}
              onValueChange={(value) => {
                if (value)
                  void navigate({
                    search: (prev) => ({ ...prev, view: value === "graph" ? "graph" : undefined }),
                  });
              }}
            >
              <SegmentedControlIndicator />
              <SegmentedControlItem value="list" class="h-[1.625rem] flex-1 gap-1.5 px-2.5">
                <Icon name="list" class="size-3.5" />
                {t("common.fields")}
              </SegmentedControlItem>
              <SegmentedControlItem value="graph" class="h-[1.625rem] flex-1 gap-1.5 px-2.5">
                <Icon name="gitBranch" class="size-3.5" />
                {t("schema.graph")}
              </SegmentedControlItem>
            </SegmentedControl>
            <div class="relative">
              <Icon
                name="search"
                class="pointer-events-none absolute top-1/2 start-2.5 size-3.5 -translate-y-1/2 text-muted"
              />
              <Input
                type="search"
                aria-label={t("schema.searchSchema")}
                placeholder={t("schema.searchModelsAndEnums")}
                class="h-8 w-full bg-surface ps-8 text-[0.8125rem]"
                value={query()}
                onValueChange={(value) => {
                  setQuery(value);
                  if (value) setListOpen(true);
                }}
              />
            </div>
            <button
              type="button"
              aria-expanded={listOpen() ? "true" : "false"}
              aria-controls="schema-list"
              class="flex h-8 w-full items-center gap-2 rounded-lg border border-line bg-surface px-2.5 text-[0.8125rem] shadow-xs transition-colors hover:bg-canvas lg:hidden"
              onClick={() => setListOpen(!listOpen())}
            >
              <Icon name="database" class="size-4 shrink-0 text-muted" />
              <span class="text-muted">{t("schema.browse")}</span>
              <span class="min-w-0 flex-1 truncate text-start font-medium">{selectedName()}</span>
              <Icon
                name="chevronDown"
                class={`size-3.5 shrink-0 text-muted transition-transform ${listOpen() ? "rotate-180" : ""}`}
              />
            </button>
          </div>
          <div id="schema-list" class={`${listOpen() ? "flex" : "hidden"} flex-1 flex-col lg:flex`}>
            <nav aria-label={t("common.schema")} class="flex flex-col gap-4 px-3 pt-1 pb-4">
              <For each={KINDS}>
                {(kind) => {
                  const items = () => models().filter((model) => model.kind === kind);
                  const shown = () => items().filter(matches);
                  return (
                    <Show when={!query().trim() || shown().length > 0}>
                      <section class="flex flex-col gap-0.5">
                        <div class="flex h-7 items-center justify-between ps-2">
                          <h2 class="text-xs font-medium text-muted">
                            {KIND_META[kind].group}
                            <span class="ms-1.5 font-normal tabular-nums opacity-70">
                              {items().length}
                            </span>
                          </h2>
                          <Show when={canEdit()}>
                            <ModelDrawer kind={kind} />
                          </Show>
                        </div>
                        <ul class="flex flex-col gap-px" aria-label={KIND_META[kind].group}>
                          <For
                            each={shown()}
                            fallback={
                              <li class="px-2 py-1 text-xs text-muted">{KIND_META[kind].empty}</li>
                            }
                          >
                            {(model) => (
                              <li>
                                <Link
                                  to="/projects/$slug/schema"
                                  params={{ slug: params().slug }}
                                  search={(prev) => ({
                                    ...prev,
                                    model: model.id,
                                    enum: undefined,
                                    view: undefined,
                                  })}
                                  class={ITEM_CLASS}
                                  aria-current={
                                    !graph() && selectedModel()?.id === model.id
                                      ? "page"
                                      : undefined
                                  }
                                  title={t("schema.fields", {
                                    displayName: model.displayName,
                                    count: model.fields.length,
                                  })}
                                >
                                  <ItemContent
                                    icon={KIND_META[kind].icon}
                                    name={model.displayName}
                                    count={model.fields.length}
                                    selected={!graph() && selectedModel()?.id === model.id}
                                  />
                                </Link>
                              </li>
                            )}
                          </For>
                        </ul>
                      </section>
                    </Show>
                  );
                }}
              </For>
              <Show when={!query().trim() || shownEnumerations().length > 0}>
                <section class="flex flex-col gap-0.5">
                  <div class="flex h-7 items-center justify-between ps-2">
                    <h2 class="text-xs font-medium text-muted">
                      <Trans
                        message="schema.enumerations"
                        values={{ count: enumerations().length }}
                        tags={{
                          span: (children) => (
                            <span class="ms-1.5 font-normal tabular-nums opacity-70">
                              {children}
                            </span>
                          ),
                        }}
                      />
                    </h2>
                    <Show when={canEdit()}>
                      <EnumerationDrawer compact />
                    </Show>
                  </div>
                  <ul class="flex flex-col gap-px" aria-label={t("schema.enumerations2")}>
                    <For
                      each={shownEnumerations()}
                      fallback={
                        <li class="px-2 py-1 text-xs text-muted">
                          {t("schema.noEnumerationsYet")}
                        </li>
                      }
                    >
                      {(enumeration) => (
                        <li>
                          <Link
                            to="/projects/$slug/schema"
                            params={{ slug: params().slug }}
                            search={(prev) => ({
                              ...prev,
                              enum: enumeration.id,
                              model: undefined,
                              view: undefined,
                            })}
                            class={ITEM_CLASS}
                            aria-current={
                              !graph() && selectedEnumeration()?.id === enumeration.id
                                ? "page"
                                : undefined
                            }
                            title={t("schema.values", {
                              displayName: enumeration.displayName,
                              count: enumeration.values.length,
                            })}
                          >
                            <ItemContent
                              icon="list"
                              name={enumeration.displayName}
                              count={enumeration.values.length}
                              selected={!graph() && selectedEnumeration()?.id === enumeration.id}
                            />
                          </Link>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>
              {/* Taxonomies (MOD-07): term trees for taxonomy fields. */}
              <Show when={!query().trim() || shownTaxonomies().length > 0}>
                <section class="flex flex-col gap-0.5">
                  <div class="flex h-7 items-center justify-between ps-2">
                    <h2 class="text-xs font-medium text-muted">
                      <Trans
                        message="schema.taxonomies"
                        values={{ count: taxonomies().length }}
                        tags={{
                          span: (children) => (
                            <span class="ms-1.5 font-normal tabular-nums opacity-70">
                              {children}
                            </span>
                          ),
                        }}
                      />
                    </h2>
                    <Show when={canEdit()}>
                      <TaxonomyDrawer compact />
                    </Show>
                  </div>
                  <ul class="flex flex-col gap-px" aria-label={t("schema.taxonomies2")}>
                    <For
                      each={shownTaxonomies()}
                      fallback={
                        <li class="px-2 py-1 text-xs text-muted">{t("schema.noTaxonomiesYet")}</li>
                      }
                    >
                      {(taxonomy) => (
                        <li>
                          <Link
                            to="/projects/$slug/schema"
                            params={{ slug: params().slug }}
                            search={(prev) => ({
                              ...prev,
                              taxonomy: taxonomy.id,
                              enum: undefined,
                              model: undefined,
                              view: undefined,
                            })}
                            class={ITEM_CLASS}
                            aria-current={
                              !graph() && selectedTaxonomy()?.id === taxonomy.id
                                ? "page"
                                : undefined
                            }
                            title={taxonomy.displayName}
                          >
                            <Icon
                              name="tag"
                              class={`size-4 shrink-0 ${
                                !graph() && selectedTaxonomy()?.id === taxonomy.id
                                  ? "text-brand"
                                  : "text-zinc-400 dark:text-zinc-500"
                              }`}
                            />
                            <span class="min-w-0 flex-1 truncate">{taxonomy.displayName}</span>
                            <TermCount taxonomyId={taxonomy.id} />
                          </Link>
                        </li>
                      )}
                    </For>
                  </ul>
                </section>
              </Show>
              <Show when={nothingMatches()}>
                <p class="px-2 py-6 text-center text-xs text-muted">
                  {t("schema.nothingMatches", { query: query().trim() })}
                </p>
              </Show>
            </nav>
            {/* Schema health (MOD-17) and schema import (MOD-12). */}
            <div class="flex flex-col gap-0.5 border-t border-line p-2">
              <SchemaHealth />
              <Show when={canEdit()}>
                <ImportSchemaDrawer />
              </Show>
            </div>
          </div>
        </aside>
        <div class="min-w-0 flex-1">
          <Page width={graph() ? "full" : "default"}>
            <Show when={canEdit()}>
              <ProposedChanges />
            </Show>
            <Switch
              fallback={
                <Card>
                  <EmptyState
                    icon="database"
                    title={t("schema.shapeYourContent")}
                    description={t("schema.modelsDescribeTheEntriesEditorsCreate")}
                    action={
                      canEdit() ? <ModelDrawer trigger={t("schema.createAModel")} /> : undefined
                    }
                  />
                </Card>
              }
            >
              <Match when={graph()}>
                <SchemaGraph selectedId={search().model ?? search().enum} />
              </Match>
              <Match when={selectedEnumeration()}>
                {(enumeration) => <EnumerationDetail enumeration={enumeration()} />}
              </Match>
              <Match when={selectedTaxonomy()}>
                {(taxonomy) => <TaxonomyDetail taxonomy={taxonomy()} />}
              </Match>
              <Match when={selectedModel()}>{(model) => <ModelDetail model={model()} />}</Match>
            </Switch>
          </Page>
        </div>
      </div>
    </SchemaEditProvider>
  );
}
