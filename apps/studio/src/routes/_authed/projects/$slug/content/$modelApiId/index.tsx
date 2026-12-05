import { createFileRoute, Link } from "@tanstack/solid-router";
import { createPaginatedQuery } from "@tessera/convex-solid";
import { Badge, Button, SelectField, tableClasses } from "@tessera/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { For, Loading, Show } from "solid-js";
import { z } from "zod";
import { Spinner } from "~/components/Spinner";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  stage: z.enum(["DRAFT", "PUBLISHED"]).default("DRAFT"),
  locale: z.string().optional(),
});

export const Route = createFileRoute("/_authed/projects/$slug/content/$modelApiId/")({
  ssr: false,
  validateSearch: searchSchema,
  component: EntriesPage,
});

const PAGE_SIZE = 25;

function EntriesPage() {
  const workspace = useWorkspace();
  const params = Route.useParams();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const model = () =>
    workspace().snapshot.models.find((candidate) => candidate.apiId === params().modelApiId);
  const locale = () => search().locale ?? workspace().environment.defaultLocale;
  const titleField = () => model()?.fields.find((field) => field.id === model()?.titleFieldId);

  // TanStack Table has no Solid 2 adapter yet; the list renders with <For>.
  const entries = createPaginatedQuery(
    api.entries.list,
    () =>
      model()
        ? {
            environmentId: workspace().environment._id,
            modelApiId: params().modelApiId,
            stage: search().stage,
            locale: locale(),
          }
        : "skip",
    { initialNumItems: PAGE_SIZE },
  );

  return (
    <Show when={model()} fallback={<p class="p-6 text-sm text-muted">This model doesn't exist.</p>}>
      {(current) => (
        <div class="flex flex-col gap-4 p-6">
          <div class="flex flex-wrap items-center justify-between gap-3">
            <h1 class="text-xl font-semibold">{current().displayName}</h1>
            <div class="flex items-center gap-3">
              <SegmentedControl<"DRAFT" | "PUBLISHED">
                aria-label="Stage"
                value={search().stage}
                onValueChange={(stage) => {
                  if (stage) void navigate({ search: (prev) => ({ ...prev, stage }) });
                }}
              >
                <SegmentedControlIndicator />
                <SegmentedControlItem value="DRAFT">Draft</SegmentedControlItem>
                <SegmentedControlItem value="PUBLISHED">Published</SegmentedControlItem>
              </SegmentedControl>
              <Show when={workspace().environment.locales.length > 1}>
                <div class="w-40">
                  <SelectField
                    label="Locale"
                    options={workspace().environment.locales.map((l) => ({
                      value: l.code,
                      label: l.displayName,
                    }))}
                    value={locale()}
                    onValueChange={(value) => {
                      if (value) void navigate({ search: (prev) => ({ ...prev, locale: value }) });
                    }}
                  />
                </div>
              </Show>
              <Link
                to="/projects/$slug/content/$modelApiId/$entryId"
                params={{ ...params(), entryId: "new" }}
                search={(prev) => ({ env: prev.env ?? "main", locale: locale() })}
                class="rounded-md bg-brand px-3 py-1.5 text-sm font-medium text-white no-underline"
              >
                New entry
              </Link>
            </div>
          </div>
          <Loading fallback={<Spinner />}>
            <table class={tableClasses.table} aria-label={`${current().displayName} entries`}>
              <thead class={tableClasses.head}>
                <tr>
                  <th class={tableClasses.headCell}>{titleField()?.displayName ?? "Entry"}</th>
                  <th class={tableClasses.headCell}>Updated</th>
                  <th class={tableClasses.headCell}>Stages</th>
                </tr>
              </thead>
              <tbody>
                <For
                  each={entries.results()}
                  fallback={
                    <tr>
                      <td colspan={3} class="px-3 py-6 text-center text-muted">
                        No entries in {search().stage === "DRAFT" ? "draft" : "published"} yet.
                      </td>
                    </tr>
                  }
                >
                  {(entry) => {
                    const title = () => {
                      const field = titleField();
                      const value = field ? entry.data[field.apiId] : undefined;
                      return typeof value === "string" && value ? value : entry.id;
                    };
                    return (
                      <tr class={tableClasses.row}>
                        <td class={tableClasses.cell}>
                          <Link
                            to="/projects/$slug/content/$modelApiId/$entryId"
                            params={{ ...params(), entryId: entry.id }}
                            search={(prev) => ({ env: prev.env ?? "main", locale: locale() })}
                            class="font-medium hover:underline"
                          >
                            {title()}
                          </Link>
                        </td>
                        <td class={`${tableClasses.cell} text-muted`}>
                          {new Date(entry.updatedAt).toLocaleString()}
                        </td>
                        <td class={`${tableClasses.cell} flex gap-1`}>
                          <For each={entry.documentInStages}>
                            {(stage) => (
                              <Badge tone={stage === "PUBLISHED" ? "success" : "neutral"}>
                                {stage}
                              </Badge>
                            )}
                          </For>
                        </td>
                      </tr>
                    );
                  }}
                </For>
              </tbody>
            </table>
            <Show when={entries.status() === "CanLoadMore"}>
              <Button variant="outline" onClick={() => entries.loadMore(PAGE_SIZE)}>
                Load more
              </Button>
            </Show>
          </Loading>
        </div>
      )}
    </Show>
  );
}
