import { useConvexMutation } from "@tessera-cms/convex-solid";
import { Button, DateTimeField, MultiSelectField, SelectField } from "@tessera-cms/ui";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@ui-sdk/solid/dialog";
import { toast } from "@ui-sdk/solid/toast";
import { createSignal, For, Show } from "solid-js";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { formatWhen, localTimeZone, zoneLabel } from "./shared";

const HOUR = 60 * 60 * 1000;

/** Quick picks for the time, computed in the person's own time zone. */
const PRESETS: { label: string; at: () => Date }[] = [
  {
    get label() {
      return t("scheduleDialog.in1Hour");
    },
    at: () => new Date(Math.ceil((Date.now() + HOUR) / 300_000) * 300_000),
  },
  {
    get label() {
      return t("scheduleDialog.tomorrow900");
    },
    at: () => {
      const date = new Date();
      date.setDate(date.getDate() + 1);
      date.setHours(9, 0, 0, 0);
      return date;
    },
  },
  {
    get label() {
      return t("scheduleDialog.nextMonday900");
    },
    at: () => {
      const date = new Date();
      date.setDate(date.getDate() + ((8 - date.getDay()) % 7 || 7));
      date.setHours(9, 0, 0, 0);
      return date;
    },
  },
];

/**
 * Schedules a publish or unpublish of one entry, or moves (`reschedule`) one already planned.
 * The time is entered in the person's time zone and saved in UTC.
 */
export function ScheduleDialog(props: {
  entryId: Id<"entries">;
  action: "publish" | "unpublish";
  /** Stages a new schedule may unpublish from; without any, it only publishes. */
  unpublishFrom?: readonly string[] | undefined;
  reschedule?: { scheduleId: Id<"scheduledActions">; runAt: number } | undefined;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  return (
    <Dialog open={props.open} onOpenChange={(open) => props.onOpenChange(open)}>
      <DialogBackdrop />
      <DialogContent class="w-full max-w-md gap-0 p-0">
        <Show when={props.open}>
          <ScheduleForm {...props} />
        </Show>
      </DialogContent>
    </Dialog>
  );
}

/** The dialog's form; created when it opens, so it starts from the defaults each time. */
function ScheduleForm(props: Parameters<typeof ScheduleDialog>[0]) {
  const workspace = useWorkspace();
  const schedule = useConvexMutation(api.scheduling.schedule);
  const reschedule = useConvexMutation(api.scheduling.reschedule);
  const stages = () => workspace().environment.stages.filter((stage) => stage.apiId !== "DRAFT");
  const locales = () => workspace().environment.locales;
  const unpublishable = () =>
    stages().filter((stage) => props.unpublishFrom?.includes(stage.apiId) ?? false);
  const [action, setAction] = createSignal<"publish" | "unpublish">(
    props.action === "unpublish" && unpublishable().length > 0 ? "unpublish" : "publish",
  );
  /** The stages offered for the action: unpublishing only from those the entry can leave. */
  const stageOptions = () => (action() === "unpublish" ? unpublishable() : stages());
  /** Published when offered, else the first stage. */
  const defaultStage = () =>
    stageOptions().some((candidate) => candidate.apiId === "PUBLISHED")
      ? "PUBLISHED"
      : (stageOptions()[0]?.apiId ?? "PUBLISHED");
  const [stage, setStage] = createSignal(defaultStage());
  const [chosenLocales, setChosenLocales] = createSignal<string[]>([]);
  const [when, setWhen] = createSignal<string | null>(
    new Date(
      props.reschedule?.runAt ?? PRESETS[0]?.at().getTime() ?? Date.now() + HOUR,
    ).toISOString(),
  );
  const [error, setError] = createSignal<string | undefined>();
  const [busy, setBusy] = createSignal(false);
  const verb = () => (action() === "publish" ? "publish" : "unpublish");

  const submit = async () => {
    const value = when();
    const runAt = value ? Date.parse(value) : Number.NaN;
    if (Number.isNaN(runAt)) {
      setError(t("scheduleDialog.chooseADateAndTime"));
      return;
    }
    setBusy(true);
    setError(undefined);
    try {
      if (props.reschedule) {
        await reschedule({
          scheduleId: props.reschedule.scheduleId,
          runAt,
          timezone: localTimeZone,
        });
      } else {
        await schedule({
          entryId: props.entryId,
          action: action(),
          stage: stage(),
          ...(chosenLocales().length > 0 ? { locales: chosenLocales() } : {}),
          runAt,
          timezone: localTimeZone,
        });
      }
      toast(
        props.reschedule
          ? t("scheduleDialog.rescheduled")
          : t("scheduleDialog.scheduledTo", { verb: verb() }),
        {
          description: formatWhen(runAt),
        },
      );
      props.onOpenChange(false);
    } catch (caught) {
      setError(toAppError(caught).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      class="flex flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <header class="flex flex-col gap-1 px-5 pt-5 pb-4">
        <DialogTitle class="text-base font-semibold">
          {props.reschedule
            ? t("scheduleDialog.reschedule")
            : t("scheduleDialog.schedule", { verb: verb() })}
        </DialogTitle>
        <DialogDescription class="text-[0.8125rem] text-muted">
          {t("scheduleDialog.itRunsAsYouAndOnly")}
          <Show when={action() === "publish"}> {t("scheduleDialog.validationRunsThenToo")}</Show>
        </DialogDescription>
      </header>
      <div class="flex flex-col gap-4 border-y border-line px-5 py-4">
        <Show when={!props.reschedule}>
          <div class="grid grid-cols-2 gap-3">
            <SelectField
              label={t("common.action")}
              options={[
                { value: "publish", label: t("common.publish") },
                ...(unpublishable().length > 0
                  ? [{ value: "unpublish", label: t("common.unpublish") }]
                  : []),
              ]}
              value={action()}
              onValueChange={(value) => {
                if (!value) return;
                setAction(value === "unpublish" ? "unpublish" : "publish");
                if (!stageOptions().some((candidate) => candidate.apiId === stage())) {
                  setStage(defaultStage());
                }
              }}
            />
            <SelectField
              label={
                action() === "publish" ? t("scheduleDialog.toStage") : t("scheduleDialog.fromStage")
              }
              options={stageOptions().map((candidate) => ({
                value: candidate.apiId,
                label: candidate.displayName,
              }))}
              value={stage()}
              onValueChange={(value) => value && setStage(value)}
            />
          </div>
        </Show>
        <div class="flex flex-col gap-2">
          <DateTimeField
            label={t("scheduleDialog.dateAndTime")}
            description={t("scheduleDialog.inYourTimeZoneSavedIn", { zoneLabel: zoneLabel() })}
            value={when()}
            onValueChange={setWhen}
            error={error()}
            required
          />
          <div class="flex flex-wrap gap-1.5">
            <For each={PRESETS}>
              {(preset) => (
                <Button
                  size="sm"
                  variant="ghost"
                  class="text-xs"
                  onClick={() => setWhen(preset.at().toISOString())}
                >
                  {preset.label}
                </Button>
              )}
            </For>
          </div>
        </div>
        <Show when={!props.reschedule && locales().length > 1}>
          <MultiSelectField
            label={t("common.locales")}
            description={t("scheduleDialog.leaveEmptyToEveryLocale", { verb: verb() })}
            placeholder={t("common.allLocales")}
            options={locales().map((locale) => ({ value: locale.code, label: locale.displayName }))}
            value={chosenLocales()}
            onValueChange={setChosenLocales}
          />
        </Show>
      </div>
      <footer class="flex items-center justify-end gap-2 px-5 py-3.5">
        <DialogClose>{t("common.cancel")}</DialogClose>
        <Button type="submit" variant="solid" disabled={busy()}>
          {props.reschedule
            ? t("scheduleDialog.reschedule")
            : t("scheduleDialog.schedule", { verb: verb() })}
        </Button>
      </footer>
    </form>
  );
}
