import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  Badge,
  Card,
  FormDrawer,
  Icon,
  type IconName,
  MultiSelectField,
  NumberField,
  RelativeTime,
  SelectField,
  SwitchField,
  TextAreaField,
  TextField,
} from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { Switch, SwitchThumb } from "@ui-sdk/solid/switch";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionArgs } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  FormGroup,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "~/components/settings/parts";
import { formatDate, t, tDynamic } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import type { AgentPresets } from "./shared";

type Preset = AgentPresets[number];
type Settings = FunctionArgs<typeof api.contentAgents.save>["settings"];

const PRESET_ICONS: Record<Preset["preset"], IconName> = {
  translator: "globe",
  seo: "search",
  summarizer: "alignLeft",
  tagger: "hash",
  linkChecker: "link",
  contentHealth: "shield",
};
/** The name of a weekday (0 = Sunday) in the Studio's language; 1 January 2023 was a Sunday. */
const weekdayName = (weekday: number) =>
  formatDate(Date.UTC(2023, 0, 1 + weekday), { weekday: "long", timeZone: "UTC" });

/** A preset's name in the Studio's language (the backend holds the English). */
const presetName = (preset: Preset) => tDynamic("agentPreset.name.", preset.preset, preset.name);

/** A new agent's settings: every model, detected fields, only empty fields. */
const defaults = (preset: Preset["preset"], enabled: boolean): Settings => ({
  enabled,
  modelIds: [],
  fields: [],
  targetLocales: [],
  onlyEmpty: true,
  collectInRelease: false,
  ...(preset === "contentHealth" ? { staleAfterDays: 180, readability: false } : {}),
});

/** The settings to save, from what's stored (the query adds fields `save` doesn't take). */
function settingsOf(preset: Preset): Settings {
  const agent = preset.agent;
  if (!agent) return defaults(preset.preset, false);
  return {
    enabled: agent.enabled,
    modelIds: agent.modelIds,
    fields: agent.fields,
    ...(agent.instructions ? { instructions: agent.instructions } : {}),
    targetLocales: agent.targetLocales,
    onlyEmpty: agent.onlyEmpty,
    ...(agent.schedule ? { schedule: agent.schedule } : {}),
    collectInRelease: agent.collectInRelease,
    ...(agent.staleAfterDays !== undefined ? { staleAfterDays: agent.staleAfterDays } : {}),
    ...(agent.readability !== undefined ? { readability: agent.readability } : {}),
  };
}

const pad = (value: number) => String(value).padStart(2, "0");

/** "Daily at 09:00 UTC", "Mondays at 07:30 UTC". */
function describeSchedule(schedule: NonNullable<Settings["schedule"]>): string {
  const time = `${pad(schedule.hour)}:${pad(schedule.minute)} UTC`;
  return schedule.frequency === "daily"
    ? t("agentsSection.dailyAt", { time })
    : t("agentsSection.sAt", { value: weekdayName(schedule.weekday ?? 1), time });
}

/**
 * Settings → AI agents (AI-03, docs/AGENTS.md): the built-in agents, each turned on or off and
 * configured: models and fields, locales, instructions, a schedule, and whether approved changes
 * collect in a release.
 */
export function AgentsSection() {
  const workspace = useWorkspace();
  const agents = useQuery(() =>
    convexQuery(api.contentAgents.list, { environmentId: workspace().environment._id }),
  );
  const canWrite = () => workspace().permissions.includes("settings:write");
  return (
    <SettingsSection
      id="ai-agents"
      title={t("agentsSection.aiAgents")}
      description={t("agentsSection.agentsThatWorkThroughEntriesAnd")}
      actions={
        <Show when={!canWrite()}>
          <ViewOnlyBadge permission="settings:write" />
        </Show>
      }
    >
      <Loading
        fallback={
          <Card flush>
            <RowsSkeleton rows={6} />
          </Card>
        }
      >
        <Show when={!agents.data.aiAvailable}>
          <p class="m-0 flex items-start gap-2 rounded-lg border border-amber-300/60 bg-amber-50 px-3 py-2.5 text-[0.8125rem] text-amber-900 dark:border-amber-400/20 dark:bg-amber-400/10 dark:text-amber-100">
            <Icon name="sparkles" class="mt-0.5 size-4 shrink-0" />
            {t("agentsSection.aiIsntSetUpOnThis")}
          </p>
        </Show>
        <Card flush>
          <ul class="m-0 flex list-none flex-col divide-y divide-line p-0">
            <For each={agents.data.presets}>
              {(preset) => <AgentRow preset={preset} canWrite={canWrite()} />}
            </For>
          </ul>
        </Card>
        <p class="m-0 text-xs text-muted">
          <Trans
            message="agentsSection.runAgentsFromSuggestionsTheContent"
            tags={{
              link: (children) => (
                <Link
                  to="/projects/$slug/suggestions"
                  params={{ slug: workspace().project.slug }}
                  search={{ env: workspace().environment.apiId }}
                  class="link"
                >
                  {children}
                </Link>
              ),
            }}
          />
        </p>
      </Loading>
    </SettingsSection>
  );
}

function AgentRow(props: { preset: Preset; canWrite: boolean }) {
  const workspace = useWorkspace();
  const save = useConvexMutation(api.contentAgents.save);
  const reset = useConvexMutation(api.contentAgents.reset);
  const confirm = createConfirm<Confirmation>();
  const enabled = () => props.preset.agent?.enabled ?? false;
  const toggle = async (next: boolean) => {
    try {
      await save({
        environmentId: workspace().environment._id,
        preset: props.preset.preset,
        settings: { ...settingsOf(props.preset), enabled: next },
      });
      toast(
        t("agentsSection.turned", {
          name: presetName(props.preset),
          value: next ? t("agentsSection.on") : t("agentsSection.off"),
        }),
      );
    } catch (error) {
      toast(t("agentsSection.couldntChangeTheAgent"), { description: toAppError(error).message });
    }
  };
  const onReset = async () => {
    const agent = props.preset.agent;
    if (!agent) return;
    const confirmed = await confirm({
      title: t("agentsSection.reset", { name: presetName(props.preset) }),
      description: t("agentsSection.itsSettingsAndScheduleGoAnd"),
      action: t("agentsSection.resetAgent"),
    });
    if (!confirmed) return;
    try {
      await reset({ agentId: agent._id });
      toast(t("agentsSection.reset2", { name: presetName(props.preset) }));
    } catch (error) {
      toast(t("agentsSection.couldntResetTheAgent"), { description: toAppError(error).message });
    }
  };
  return (
    <li class="group/row flex items-start gap-3.5 px-5 py-4">
      <span class="mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-lg bg-brand-soft text-brand">
        <Icon name={PRESET_ICONS[props.preset.preset]} class="size-4" />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="text-sm font-medium">{presetName(props.preset)}</span>
          <Show when={!props.preset.usesAi}>
            <Badge>{t("agentsSection.noAi")}</Badge>
          </Show>
          <Show when={enabled() && props.preset.agent?.schedule}>
            {(schedule) => (
              <Badge tone="info">
                <Icon name="clock" class="size-3" />
                {describeSchedule(schedule())}
              </Badge>
            )}
          </Show>
          <Show when={props.preset.agent?.collectInRelease && enabled()}>
            <Badge>
              <Icon name="layers" class="size-3" />
              {t("common.release")}
            </Badge>
          </Show>
        </div>
        <p class="m-0 text-[0.8125rem] leading-5 text-muted">
          {tDynamic("agentPreset.description.", props.preset.preset, props.preset.description)}
        </p>
        <Show when={enabled() && props.preset.agent?.nextRunAt}>
          {(nextRunAt) => (
            <p class="m-0 text-xs text-muted">
              <Trans
                message="agentsSection.nextRun"
                values={{ relativeTime: <RelativeTime time={nextRunAt()} /> }}
              />
            </p>
          )}
        </Show>
      </div>
      <div class="flex shrink-0 items-center gap-1">
        <Show when={props.canWrite}>
          <AgentDrawer preset={props.preset} />
          <Show when={props.preset.agent}>
            <RowMenu label={t("agentsSection.moreActionsFor", { name: presetName(props.preset) })}>
              <MenuItem
                class="text-red-600 dark:text-red-400"
                data-agent-confirm={t("agentsSection.forgetsTheAgentsSettingsAndSchedule")}
                onSelect={() => void onReset()}
              >
                <MenuItemIcon>
                  <Icon name="trash" />
                </MenuItemIcon>
                {t("agentsSection.reset3")}
              </MenuItem>
            </RowMenu>
          </Show>
        </Show>
        <Switch
          class="ms-2"
          aria-label={t("agentsSection.on2", { name: presetName(props.preset) })}
          checked={enabled()}
          disabled={!props.canWrite}
          onCheckedChange={(checked) => void toggle(checked)}
        >
          <SwitchThumb />
        </Switch>
      </div>
      <ConfirmDialog controller={confirm.controller} />
    </li>
  );
}

interface AgentValues extends Record<string, unknown> {
  modelIds: string[];
  /** `modelId:fieldId`. */
  fields: string[];
  targetLocales: string[];
  instructions: string;
  onlyEmpty: boolean;
  collectInRelease: boolean;
  frequency: "off" | "daily" | "weekly";
  time: string;
  weekday: string;
  staleAfterDays: number | null;
  readability: boolean;
}

/** Configures one agent; saving keeps it on or off as it was (turned on when it's new). */
function AgentDrawer(props: { preset: Preset }) {
  const workspace = useWorkspace();
  const save = useConvexMutation(api.contentAgents.save);
  const [open, setOpen] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const kind = () => props.preset.preset;
  const initial = (): AgentValues => {
    const settings = settingsOf(props.preset);
    return {
      modelIds: settings.modelIds,
      fields: settings.fields.map((ref) => `${ref.modelId}:${ref.fieldId}`),
      targetLocales: settings.targetLocales,
      instructions: settings.instructions ?? "",
      onlyEmpty: settings.onlyEmpty,
      collectInRelease: settings.collectInRelease,
      frequency: settings.schedule?.frequency ?? "off",
      time: settings.schedule
        ? `${pad(settings.schedule.hour)}:${pad(settings.schedule.minute)}`
        : "06:00",
      weekday: String(settings.schedule?.weekday ?? 1),
      staleAfterDays: settings.staleAfterDays ?? 180,
      readability: settings.readability ?? false,
    };
  };
  const form = createForm<AgentValues>({
    defaultValues: initial(),
    onSubmit: async (values) => {
      setError(null);
      const [hour, minute] = values.time.split(":").map(Number);
      const settings: Settings = {
        // New agents start on; configuring an agent that's off keeps it off.
        enabled: props.preset.agent?.enabled ?? true,
        modelIds: values.modelIds,
        fields: values.fields.flatMap((key) => {
          const [modelId, fieldId] = key.split(":");
          return modelId && fieldId ? [{ modelId, fieldId }] : [];
        }),
        ...(values.instructions.trim() ? { instructions: values.instructions.trim() } : {}),
        targetLocales: values.targetLocales,
        onlyEmpty: values.onlyEmpty,
        collectInRelease: values.collectInRelease,
        ...(values.frequency !== "off"
          ? {
              schedule: {
                frequency: values.frequency,
                hour: hour ?? Number.NaN,
                minute: minute ?? Number.NaN,
                ...(values.frequency === "weekly" ? { weekday: Number(values.weekday) } : {}),
              },
            }
          : {}),
        ...(kind() === "contentHealth"
          ? { staleAfterDays: values.staleAfterDays ?? 180, readability: values.readability }
          : {}),
      };
      try {
        await save({
          environmentId: workspace().environment._id,
          preset: props.preset.preset,
          settings,
        });
        toast(t("agentsSection.saved", { name: presetName(props.preset) }));
        setOpen(false);
      } catch (caught) {
        const appError = toAppError(caught);
        const fieldErrors = fieldErrorsOf(appError);
        form.setErrors(fieldErrors);
        setError(Object.keys(fieldErrors).length > 0 ? null : appError.message);
      }
    },
  });
  const modelName = (modelId: string) =>
    workspace().snapshot.models.find((model) => model.id === modelId)?.displayName ?? modelId;
  const fieldName = (modelId: string, fieldId: string) =>
    workspace()
      .snapshot.models.find((model) => model.id === modelId)
      ?.fields.find((field) => field.id === fieldId)?.displayName ?? fieldId;
  /** The models in scope: those chosen, or every model the agent can work in. */
  const scoped = () =>
    props.preset.models.filter(
      (model) =>
        model.fieldIds.length > 0 &&
        (form.values().modelIds.length === 0 || form.values().modelIds.includes(model.modelId)),
    );
  const detected = () =>
    scoped()
      .flatMap((model) =>
        model.detected.map(
          (fieldId) => `${modelName(model.modelId)} › ${fieldName(model.modelId, fieldId)}`,
        ),
      )
      .slice(0, 6);
  const locales = () => workspace().environment.locales;
  const writesText = () => kind() !== "linkChecker" && kind() !== "contentHealth";

  return (
    <FormDrawer
      trigger={t("agentsSection.configure")}
      triggerLabel={t("agentsSection.configure2", { name: presetName(props.preset) })}
      triggerVariant="ghost"
      triggerSize="sm"
      title={presetName(props.preset)}
      description={tDynamic(
        "agentPreset.description.",
        props.preset.preset,
        props.preset.description,
      )}
      open={open()}
      onOpenChange={(next) => {
        if (next) {
          form.reset(initial());
          setError(null);
        }
        setOpen(next);
      }}
      onSubmit={() => void form.submit()}
      submitLabel={t("agentsSection.saveAgent")}
      submitting={form.isSubmitting()}
    >
      <FormGroup title={t("agentsSection.whatItWorksOn")}>
        <MultiSelectField
          label={t("common.models")}
          placeholder={t("agentsSection.everyModelItHasFieldsIn")}
          options={props.preset.models
            .filter((model) => model.fieldIds.length > 0)
            .map((model) => ({ value: model.modelId, label: modelName(model.modelId) }))}
          value={form.values().modelIds}
          error={form.errors().modelIds}
          onValueChange={(value) => form.setValue("modelIds", value)}
        />
        <MultiSelectField
          label={
            writesText() ? t("agentsSection.fieldsItWrites") : t("agentsSection.fieldsItChecks")
          }
          placeholder={t("agentsSection.pickedByNameAndType")}
          description={
            detected().length > 0
              ? t("agentsSection.leaveEmptyToUseTheFields", { detected: detected().join(", ") })
              : t("agentsSection.leaveEmptyToLetItPick")
          }
          options={scoped().flatMap((model) =>
            model.fieldIds.map((fieldId) => ({
              value: `${model.modelId}:${fieldId}`,
              label: `${modelName(model.modelId)} › ${fieldName(model.modelId, fieldId)}`,
            })),
          )}
          value={form.values().fields}
          error={form.errors().fields}
          onValueChange={(value) => form.setValue("fields", value)}
        />
        <Show when={writesText() && locales().length > 1}>
          <MultiSelectField
            label={
              kind() === "translator"
                ? t("agentsSection.translateInto")
                : t("agentsSection.writeLocalizedFieldsIn")
            }
            placeholder={
              kind() === "translator"
                ? t("agentsSection.everyOtherLocale")
                : t("agentsSection.theDefaultLocale")
            }
            options={locales()
              .filter(
                (locale) =>
                  kind() !== "translator" || locale.code !== workspace().environment.defaultLocale,
              )
              .map((locale) => ({ value: locale.code, label: locale.displayName }))}
            value={form.values().targetLocales}
            error={form.errors().targetLocales}
            onValueChange={(value) => form.setValue("targetLocales", value)}
          />
        </Show>
        <Show when={writesText()}>
          <SwitchField
            label={t("agentsSection.onlyFillEmptyFields")}
            description={t("agentsSection.whenOffItAlsoSuggestsNew")}
            checked={form.values().onlyEmpty}
            onCheckedChange={(checked) => form.setValue("onlyEmpty", checked)}
          />
        </Show>
        <Show when={kind() === "contentHealth"}>
          <NumberField
            label={t("agentsSection.staleAfterDays")}
            description={t("agentsSection.entriesNotUpdatedForLongerAre")}
            value={form.values().staleAfterDays}
            error={form.errors().staleAfterDays}
            onValueChange={(value) => form.setValue("staleAfterDays", value)}
          />
          <SwitchField
            label={t("agentsSection.readabilityPassAi")}
            description={t("agentsSection.alsoSuggestsClearerRewritesOfLong")}
            checked={form.values().readability}
            onCheckedChange={(checked) => form.setValue("readability", checked)}
          />
        </Show>
      </FormGroup>
      <Show when={props.preset.usesAi || kind() === "contentHealth"}>
        <FormGroup
          title={t("agentsSection.instructions")}
          description={t("agentsSection.addedToTheAgentsOwnInstructions")}
        >
          <TextAreaField
            label={t("agentsSection.instructions")}
            rows={3}
            value={form.values().instructions}
            error={form.errors().instructions}
            onValueChange={(value) => form.setValue("instructions", value)}
          />
        </FormGroup>
      </Show>
      <FormGroup
        title={t("common.schedule")}
        description={t("agentsSection.scheduledRunsCoverTheNewest500")}
      >
        <SelectField
          label={t("agentsSection.runs")}
          options={[
            { value: "off", label: t("agentsSection.onlyWhenStarted") },
            { value: "daily", label: t("agentsSection.everyDay") },
            { value: "weekly", label: t("agentsSection.everyWeek") },
          ]}
          value={form.values().frequency}
          error={form.errors().schedule}
          onValueChange={(value) =>
            form.setValue("frequency", value === "daily" || value === "weekly" ? value : "off")
          }
        />
        <Show when={form.values().frequency !== "off"}>
          <div class="grid grid-cols-2 gap-3">
            <Show when={form.values().frequency === "weekly"}>
              <SelectField
                label={t("agentsSection.day")}
                options={[0, 1, 2, 3, 4, 5, 6].map((day) => ({
                  value: String(day),
                  label: weekdayName(day),
                }))}
                value={form.values().weekday}
                onValueChange={(value) => value && form.setValue("weekday", value)}
              />
            </Show>
            <TextField
              label={t("agentsSection.timeUtc")}
              placeholder="06:00"
              value={form.values().time}
              onValueChange={(value) => form.setValue("time", value)}
            />
          </div>
        </Show>
      </FormGroup>
      <FormGroup title={t("common.publishing")}>
        <SwitchField
          label={t("agentsSection.collectApprovedChangesInARelease")}
          description={t("agentsSection.eachApprovedChangeAddsItsEntry")}
          checked={form.values().collectInRelease}
          onCheckedChange={(checked) => form.setValue("collectInRelease", checked)}
        />
      </FormGroup>
      <FormError message={error()} />
    </FormDrawer>
  );
}
