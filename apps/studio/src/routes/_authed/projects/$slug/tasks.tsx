import { useQuery } from "@tanstack/solid-query";
import { createFileRoute } from "@tanstack/solid-router";
import { convexQuery } from "@tessera/convex-solid";
import { Button, Card, EmptyState, Icon, Page, PageHeader, Skeleton } from "@tessera/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { createSignal, For, Loading, Show } from "solid-js";
import { z } from "zod";
import { TaskRow, TaskSheet } from "~/components/collaboration/tasks";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

const VIEWS = [
  {
    value: "mine",
    get label() {
      return t("common.myTasks");
    },
  },
  {
    value: "all",
    get label() {
      return t("tasks.all");
    },
  },
  {
    value: "overdue",
    get label() {
      return t("tasks.overdue");
    },
  },
] as const;
const STATUSES = [
  {
    value: "open",
    get label() {
      return t("common.open");
    },
  },
  {
    value: "done",
    get label() {
      return t("common.done");
    },
  },
] as const;

const searchSchema = z.object({
  view: z.enum(["mine", "all", "overdue"]).optional().catch(undefined),
  status: z.enum(["open", "done"]).optional().catch(undefined),
  /** An assignee's user id. */
  assignee: z.string().optional().catch(undefined),
  /** A model's apiId. */
  model: z.string().optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/projects/$slug/tasks")({
  ssr: false,
  validateSearch: searchSchema,
  component: TasksPage,
});

/** Tasks (COL-04): the person's, everyone's or the overdue ones, filtered, completed inline. */
function TasksPage() {
  const workspace = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const [creating, setCreating] = createSignal(false);
  const view = () => search().view ?? "mine";
  const status = () => search().status ?? "open";
  const members = useQuery(() =>
    convexQuery(api.tasks.assignable, { environmentId: workspace().environment._id }),
  );
  const tasks = useQuery(() =>
    convexQuery(api.tasks.list, {
      environmentId: workspace().environment._id,
      view: view(),
      status: status(),
      ...(search().assignee && view() !== "mine" ? { assigneeId: search().assignee } : {}),
      ...(search().model ? { modelApiId: search().model } : {}),
    }),
  );
  const models = () => workspace().snapshot.models.filter((model) => model.kind !== "component");
  const setSearch = (patch: Partial<z.infer<typeof searchSchema>>) =>
    void navigate({ search: (prev) => ({ ...prev, ...patch }) });

  return (
    <Page width="default">
      <PageHeader
        title={t("common.tasks")}
        description={t("tasks.toDosOnEntriesAndThe")}
        actions={
          <Show when={workspace().permissions.includes("content:update")}>
            <Button variant="solid" onClick={() => setCreating(true)}>
              <Icon name="plus" />
              {t("tasks.newTask")}
            </Button>
            <TaskSheet open={creating()} onOpenChange={setCreating} />
          </Show>
        }
      />
      <Card flush>
        <div
          role="toolbar"
          aria-label={t("tasks.taskFilters")}
          class="flex flex-wrap items-center gap-2 border-b border-line px-4 py-2.5"
        >
          <SegmentedControl<(typeof VIEWS)[number]["value"]>
            aria-label={t("common.show")}
            value={view()}
            onValueChange={(value) => value && setSearch({ view: value })}
            class="text-[0.8125rem]"
          >
            <SegmentedControlIndicator />
            <For each={VIEWS}>
              {(option) => (
                <SegmentedControlItem value={option.value}>{option.label}</SegmentedControlItem>
              )}
            </For>
          </SegmentedControl>
          <Show when={view() !== "overdue"}>
            <SegmentedControl<(typeof STATUSES)[number]["value"]>
              aria-label={t("common.status")}
              value={status()}
              onValueChange={(value) => value && setSearch({ status: value })}
              class="text-[0.8125rem]"
            >
              <SegmentedControlIndicator />
              <For each={STATUSES}>
                {(option) => (
                  <SegmentedControlItem value={option.value}>{option.label}</SegmentedControlItem>
                )}
              </For>
            </SegmentedControl>
          </Show>
          <div class="ms-auto flex flex-wrap items-center gap-2">
            <Show when={view() !== "mine"}>
              <Loading fallback={<Skeleton class="h-8 w-32" />}>
                <Select<string>
                  value={search().assignee ?? ""}
                  onValueChange={(value) =>
                    setSearch({ assignee: typeof value === "string" && value ? value : undefined })
                  }
                  itemToLabel={(value) =>
                    members.data.find((person) => person.id === value)?.name ?? t("common.anyone")
                  }
                >
                  <SelectTrigger
                    aria-label={t("tasks.assignee")}
                    class="h-8 min-w-32 gap-1.5 px-2.5 text-[0.8125rem]"
                  >
                    <Icon name="users" class="size-3.5 shrink-0 text-muted" />
                    <SelectValue class="flex-1 truncate text-start" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="">{t("common.anyone")}</SelectItem>
                    <For each={members.data}>
                      {(person) => <SelectItem value={person.id}>{person.name}</SelectItem>}
                    </For>
                  </SelectContent>
                </Select>
              </Loading>
            </Show>
            <Select<string>
              value={search().model ?? ""}
              onValueChange={(value) =>
                setSearch({ model: typeof value === "string" && value ? value : undefined })
              }
              itemToLabel={(value) =>
                models().find((model) => model.apiId === value)?.displayName ?? t("tasks.anyModel")
              }
            >
              <SelectTrigger
                aria-label={t("common.model")}
                class="h-8 min-w-32 gap-1.5 px-2.5 text-[0.8125rem]"
              >
                <Icon name="fileText" class="size-3.5 shrink-0 text-muted" />
                <SelectValue class="flex-1 truncate text-start" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="">{t("tasks.anyModel")}</SelectItem>
                <For each={models()}>
                  {(model) => <SelectItem value={model.apiId}>{model.displayName}</SelectItem>}
                </For>
              </SelectContent>
            </Select>
          </div>
        </div>
        <Loading
          fallback={
            <div class="flex flex-col gap-3 p-5">
              <Skeleton class="h-12" />
              <Skeleton class="h-12" />
              <Skeleton class="h-12" />
            </div>
          }
        >
          <ul class="m-0 list-none divide-y divide-line p-0" aria-label={t("common.tasks")}>
            <For
              each={tasks.data}
              keyed={(task) => task._id}
              fallback={
                <li>
                  <EmptyState
                    icon="circleCheck"
                    title={
                      view() === "overdue"
                        ? t("tasks.nothingOverdue")
                        : status() === "done"
                          ? t("tasks.nothingDoneYet")
                          : view() === "mine"
                            ? t("tasks.nothingAssignedToYou")
                            : t("tasks.noOpenTasks")
                    }
                    description={t("tasks.addTasksFromAnEntrysTasks")}
                  />
                </li>
              }
            >
              {(task) => <TaskRow task={task()} showEntry />}
            </For>
          </ul>
        </Loading>
      </Card>
    </Page>
  );
}
