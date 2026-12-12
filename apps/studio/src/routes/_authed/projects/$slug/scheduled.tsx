import { useQuery } from "@tanstack/solid-query";
import { createFileRoute, Link } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import {
  Button,
  Card,
  EmptyState,
  Icon,
  IconButton,
  ListSkeleton,
  Page,
  PageHeader,
} from "@tessera-cms/ui";
import {
  SegmentedControl,
  SegmentedControlIndicator,
  SegmentedControlItem,
} from "@ui-sdk/solid/segmented-control";
import { For, Loading } from "solid-js";
import { z } from "zod";
import { AgendaList } from "~/components/publishing/Agenda";
import { MonthCalendar, monthGrid } from "~/components/publishing/Calendar";
import { zoneLabel } from "~/components/publishing/shared";
import { dateFormatter, t } from "~/i18n";
import { api } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";

const FILTERS = [
  {
    value: "pending",
    get label() {
      return t("scheduled.upcoming");
    },
  },
  {
    value: "completed",
    get label() {
      return t("scheduled.completed");
    },
  },
  {
    value: "failed",
    get label() {
      return t("common.failed");
    },
  },
] as const;

type Filter = (typeof FILTERS)[number]["value"];

const searchSchema = z.object({
  /** The calendar's month, `YYYY-MM`; the current month when absent. */
  month: z
    .string()
    .regex(/^\d{4}-\d{2}$/)
    .optional()
    .catch(undefined),
  filter: z.enum(["pending", "completed", "failed"]).optional().catch(undefined),
});

export const Route = createFileRoute("/_authed/projects/$slug/scheduled")({
  ssr: false,
  validateSearch: searchSchema,
  component: ScheduledPage,
});

const monthFormat = () => dateFormatter({ month: "long", year: "numeric" });
const monthParam = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;

/** Scheduled publishing at a glance (PUB-07): a month calendar, then the agenda by outcome. */
function ScheduledPage() {
  const workspace = useWorkspace();
  const search = Route.useSearch();
  const navigate = Route.useNavigate();
  const month = () => {
    const [year, monthNumber] = (search().month ?? monthParam(new Date())).split("-").map(Number);
    return new Date(year ?? new Date().getFullYear(), (monthNumber ?? 1) - 1, 1);
  };
  const filter = (): Filter => search().filter ?? "pending";
  const shift = (months: number | null) =>
    void navigate({
      search: (prev) => ({
        ...prev,
        month:
          months === null
            ? undefined
            : monthParam(new Date(month().getFullYear(), month().getMonth() + months, 1)),
      }),
    });
  const calendar = useQuery(() => {
    const { from, to } = monthGrid(month());
    return convexQuery(api.scheduling.calendar, {
      environmentId: workspace().environment._id,
      from,
      to,
    });
  });
  const agenda = useQuery(() =>
    convexQuery(api.scheduling.agenda, {
      environmentId: workspace().environment._id,
      filter: filter(),
    }),
  );

  return (
    <Page width="wide">
      <PageHeader
        title={t("common.scheduled")}
        description={t("scheduled.publishesUnpublishesAndReleasesPlannedFor", {
          zoneLabel: zoneLabel(),
        })}
        actions={
          <Button
            render={(attributes) => (
              <Link
                {...attributes}
                to="/projects/$slug/releases"
                params={{ slug: workspace().project.slug }}
                search={{ env: workspace().environment.apiId }}
              />
            )}
          >
            <Icon name="layers" />
            {t("common.releases")}
          </Button>
        }
      />
      <Card
        title={monthFormat().format(month())}
        flush
        actions={
          <div class="flex items-center gap-1">
            <Button size="sm" variant="ghost" onClick={() => shift(null)}>
              {t("scheduled.today")}
            </Button>
            <IconButton
              icon="chevronRight"
              class="rotate-180"
              size="sm"
              variant="ghost"
              label={t("scheduled.previousMonth")}
              onClick={() => shift(-1)}
            />
            <IconButton
              icon="chevronRight"
              size="sm"
              variant="ghost"
              label={t("scheduled.nextMonth")}
              onClick={() => shift(1)}
            />
          </div>
        }
      >
        {/* The month's grid doesn't depend on the data: it shows at once and fills in. */}
        <Loading fallback={<MonthCalendar month={month()} items={[]} loading />}>
          <MonthCalendar month={month()} items={calendar.data} />
        </Loading>
      </Card>
      <Card
        title={t("scheduled.agenda")}
        flush
        actions={
          <SegmentedControl<Filter>
            aria-label={t("common.show")}
            value={filter()}
            onValueChange={(value) =>
              value && void navigate({ search: (prev) => ({ ...prev, filter: value }) })
            }
            class="text-[0.8125rem]"
          >
            <SegmentedControlIndicator />
            <For each={FILTERS}>
              {(option) => (
                <SegmentedControlItem value={option.value}>{option.label}</SegmentedControlItem>
              )}
            </For>
          </SegmentedControl>
        }
      >
        <Loading fallback={<ListSkeleton rows={3} />}>
          <AgendaList
            items={agenda.data}
            actions
            empty={
              <EmptyState
                icon="calendar"
                title={
                  filter() === "pending"
                    ? t("scheduled.nothingScheduled")
                    : filter() === "failed"
                      ? t("scheduled.nothingFailed")
                      : t("scheduled.nothingHasRunYet")
                }
                description={
                  filter() === "pending"
                    ? t("scheduled.scheduleAPublishFromAnEntrys")
                    : t("scheduled.scheduledActionsAndReleasesShowUp")
                }
              />
            }
          />
        </Loading>
      </Card>
    </Page>
  );
}
