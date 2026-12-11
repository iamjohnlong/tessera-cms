import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Badge, Icon, Skeleton } from "@tessera/ui";
import { For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

/**
 * "Used in" (AST-04): the entries whose asset fields hold the asset, with the fields, stages and
 * locales, and the entries that embed one of them in rich text. Each links to its editor.
 */
export function AssetUsage(props: { assetId: Id<"assets"> }) {
  return (
    <section aria-labelledby="asset-usage" class="flex flex-col gap-2">
      <h3 id="asset-usage" class="m-0 text-[0.8125rem] font-semibold">
        {t("assetUsage.usedIn")}
      </h3>
      <Loading
        fallback={
          <div role="status" class="flex flex-col gap-1.5">
            <span class="sr-only">{t("assetUsage.loadingWhereItsUsed")}</span>
            <Skeleton class="h-10 w-full rounded-lg opacity-15" />
            <Skeleton class="h-10 w-full rounded-lg opacity-10" />
          </div>
        }
      >
        <UsageList assetId={props.assetId} />
      </Loading>
    </section>
  );
}

function UsageList(props: { assetId: Id<"assets"> }) {
  const workspace = useWorkspace();
  const usage = useQuery(() => convexQuery(api.assetUsages.usage, { assetId: props.assetId }));
  const linkProps = (entry: { entryId: Id<"entries">; modelApiId: string }) => ({
    to: "/projects/$slug/content/$modelApiId/$entryId" as const,
    params: {
      slug: workspace().project.slug,
      modelApiId: entry.modelApiId,
      entryId: entry.entryId,
    },
    search: { env: workspace().environment.apiId },
  });
  const stageName = (apiId: string) =>
    workspace().environment.stages.find((stage) => stage.apiId === apiId)?.displayName ?? apiId;

  return (
    <Show
      when={(usage.data?.entries.length ?? 0) + (usage.data?.embeddedIn.length ?? 0) > 0}
      fallback={
        <p class="m-0 rounded-lg border border-dashed border-line px-3 py-2.5 text-xs text-muted">
          {t("assetUsage.noEntriesUseThisAsset", {
            value: usage.data?.hidden ? t("assetUsage.thatYouCanSee") : "",
          })}
        </p>
      }
    >
      <ul class="m-0 flex list-none flex-col divide-y divide-line overflow-hidden rounded-lg border border-line p-0">
        <For each={usage.data?.entries ?? []}>
          {(entry) => (
            <li class="flex items-center gap-3 px-3 py-2">
              <Icon name="fileText" class="size-4 shrink-0 text-muted" />
              <div class="flex min-w-0 flex-1 flex-col">
                <Link
                  {...linkProps(entry)}
                  class="truncate text-[0.8125rem] font-medium hover:underline"
                >
                  {entry.title ?? t("common.untitled")}
                </Link>
                <span class="truncate text-xs text-muted">
                  {entry.modelName} · {entry.fields.join(", ")}
                  {entry.locales.some((locale) => locale !== "*")
                    ? ` · ${entry.locales.filter((locale) => locale !== "*").join(", ")}`
                    : ""}
                </span>
              </div>
              <span class="flex shrink-0 gap-1">
                <For each={entry.stages}>
                  {(stage) => (
                    <Badge tone={stage === "DRAFT" ? "neutral" : "success"}>
                      {stageName(stage)}
                    </Badge>
                  )}
                </For>
              </span>
            </li>
          )}
        </For>
        <For each={usage.data?.embeddedIn ?? []}>
          {(entry) => (
            <li class="flex items-center gap-3 px-3 py-2">
              <Icon name="link" class="size-4 shrink-0 text-muted" />
              <div class="flex min-w-0 flex-1 flex-col">
                <Link
                  {...linkProps(entry)}
                  class="truncate text-[0.8125rem] font-medium hover:underline"
                >
                  {entry.title ?? t("common.untitled")}
                </Link>
                <span class="truncate text-xs text-muted">
                  {t("assetUsage.embedsIn", {
                    modelName: entry.modelName,
                    title: entry.via.title ?? t("common.untitled"),
                    field: entry.field,
                  })}
                </span>
              </div>
              <Badge>{t("assetUsage.embed")}</Badge>
            </li>
          )}
        </For>
      </ul>
      <Show when={usage.data?.hidden}>
        {(hidden) => (
          <p class="m-0 text-xs text-muted">
            {t("assetUsage.moreYouCantOpenUseIt", { hidden: hidden() })}
          </p>
        )}
      </Show>
    </Show>
  );
}
