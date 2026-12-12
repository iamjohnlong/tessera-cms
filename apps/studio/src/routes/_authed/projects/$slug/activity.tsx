import { createFileRoute } from "@tanstack/solid-router";
import { Card, Icon, Page, PageHeader } from "@tessera-cms/ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { For, Show } from "solid-js";
import { z } from "zod";
import { ActivityFeed } from "~/components/collaboration/activity";
import { t } from "~/i18n";
import { useWorkspace } from "~/lib/workspace";

const searchSchema = z.object({
  /** A model's apiId: only its entries' activity. */
  model: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/projects/$slug/activity")({
  ssr: false,
  validateSearch: searchSchema,
  component: ActivityPage,
});

/** The project's activity feed (COL-06) in this environment, optionally for one model. */
function ActivityPage() {
  const workspace = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const models = () => workspace().snapshot.models.filter((model) => model.kind !== "component");
  return (
    <Page width="default">
      <PageHeader
        title={t("common.activity")}
        description={t("activity.editsPublishesWorkflowMovesCommentsTasks")}
      />
      <Card
        title={
          models().find((model) => model.apiId === search().model)?.displayName ??
          t("activity.allContent")
        }
        flush
        actions={
          <Select<string>
            value={search().model ?? ""}
            onValueChange={(value) =>
              void navigate({
                search: (prev) => ({
                  ...prev,
                  model: typeof value === "string" && value ? value : undefined,
                }),
              })
            }
            itemToLabel={(value) =>
              models().find((model) => model.apiId === value)?.displayName ??
              t("activity.allModels")
            }
          >
            <SelectTrigger
              aria-label={t("common.model")}
              class="h-8 min-w-36 gap-1.5 px-2.5 text-[0.8125rem]"
            >
              <Icon name="filter" class="size-3.5 shrink-0 text-muted" />
              <SelectValue class="flex-1 truncate text-start" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="">{t("activity.allModels")}</SelectItem>
              <For each={models()}>
                {(model) => <SelectItem value={model.apiId}>{model.displayName}</SelectItem>}
              </For>
            </SelectContent>
          </Select>
        }
      >
        {/* Keyed on the model, so switching starts the list over. */}
        <Show when={search().model ?? "*"} keyed>
          {(model) => (
            <ActivityFeed
              scope={model === "*" ? { kind: "environment" } : { kind: "model", modelApiId: model }}
              limit={50}
              showEntry
              emptyDescription={t("activity.editsPublishesCommentsAndTasksShow")}
            />
          )}
        </Show>
      </Card>
    </Page>
  );
}
