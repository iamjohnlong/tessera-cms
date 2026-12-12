import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import { Badge, Button, Card, Icon, NumberField, RelativeTime } from "@tessera-cms/ui";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, Loading, Show } from "solid-js";
import { locale, t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { DetailRow, FormError, Mono, RowsSkeleton, SettingsSection, ViewOnlyBadge } from "./parts";

type Settings = FunctionReturnType<typeof api.aiUsage.settings>;

/** The limits form: null is "no limit". */
interface Draft {
  monthlyTokens: number | null;
  userDailyTokens: number | null;
  agentMonthlyTokens: number | null;
  userPerMinute: number | null;
}

const toDraft = (saved: Settings): Draft => ({
  monthlyTokens: saved.monthlyTokens,
  userDailyTokens: saved.userDailyTokens,
  agentMonthlyTokens: saved.agentMonthlyTokens,
  userPerMinute: saved.userPerMinute,
});

const tokens = (value: number) => new Intl.NumberFormat(locale()).format(value);

/** AI-08: the project's AI budgets and limits, this month's usage and the provider's setup. */
export function AiSection() {
  const workspace = useWorkspace();
  const settings = useQuery(() =>
    convexQuery(api.aiUsage.settings, { projectId: workspace().project._id }),
  );
  const canWrite = () => workspace().permissions.includes("settings:write");
  return (
    <SettingsSection
      id="ai"
      title={t("settings.ai")}
      description={t("aiSection.budgetsAndLimitsForThisProjects")}
      actions={
        <Show when={!canWrite()}>
          <ViewOnlyBadge permission="settings:write" />
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton rows={6} />}>
        <Show when={settings.data}>
          {(saved) => (
            <>
              <MonthCard saved={saved()} />
              <ProviderCard saved={saved()} />
              <BudgetForm saved={saved()} canWrite={canWrite()} />
            </>
          )}
        </Show>
      </Loading>
    </SettingsSection>
  );
}

function MonthCard(props: { saved: Settings }) {
  const workspace = useWorkspace();
  const share = () =>
    props.saved.monthlyTokens
      ? Math.min(1, props.saved.usedThisMonth / props.saved.monthlyTokens)
      : props.saved.monthlyTokens === 0
        ? 1
        : null;
  const tone = () => {
    const value = share() ?? 0;
    return value >= 1 ? "bg-red-500" : value >= 0.8 ? "bg-amber-500" : "bg-brand";
  };
  return (
    <Card
      title={t("aiSection.thisMonth")}
      description={t("aiSection.usageAgainstTheMonthlyBudgetAcross")}
      actions={
        <Link
          to="/projects/$slug/settings"
          params={{ slug: workspace().project.slug }}
          search={(prev) => ({ ...prev, section: "usage" })}
          class="link text-[0.8125rem]"
        >
          {t("aiSection.usageByDay")}
        </Link>
      }
    >
      <div class="flex flex-col gap-3">
        <div class="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <p class="m-0 text-sm">
            <span class="text-xl font-semibold tracking-tight tabular-nums">
              {tokens(props.saved.usedThisMonth)}
            </span>{" "}
            <span class="text-muted">
              <Show
                when={props.saved.monthlyTokens !== null}
                fallback={t("aiSection.tokensNoMonthlyBudget")}
              >
                {t("aiSection.ofTokens", { monthlyTokens: tokens(props.saved.monthlyTokens ?? 0) })}
              </Show>
            </span>
          </p>
          <span class="text-xs text-muted">
            <Trans
              message="aiSection.resets"
              values={{ relativeTime: <RelativeTime time={props.saved.monthResetsAt} /> }}
            />
          </span>
        </div>
        <Show when={share() !== null}>
          <div
            class="h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10"
            role="progressbar"
            aria-label={t("aiSection.monthlyBudgetUsed")}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round((share() ?? 0) * 100)}
          >
            <div
              class={`h-full rounded-full transition-[width] ${tone()}`}
              style={{ width: `${Math.round((share() ?? 0) * 100)}%` }}
            />
          </div>
        </Show>
        <p class="m-0 text-xs text-muted">
          {t("aiSection.youveUsedTokensToday", {
            usedTodayByYou: tokens(props.saved.usedTodayByYou),
          })}
          <Show when={props.saved.userDailyTokens !== null}>
            {t("aiSection.ofYourDailyAllowance", {
              userDailyTokens: tokens(props.saved.userDailyTokens ?? 0),
            })}
          </Show>
          {t("aiSection.ownersGetANotificationAt80")}
        </p>
      </div>
    </Card>
  );
}

function ProviderCard(props: { saved: Settings }) {
  return (
    <Card
      title={t("aiSection.provider")}
      description={t("aiSection.setOnTheConvexDeploymentBy")}
      flush
    >
      <dl class="m-0 divide-y divide-line">
        <DetailRow label={t("aiSection.provider")}>
          <Show
            when={props.saved.provider.keySet}
            fallback={
              <Badge tone="warning">
                <Icon name="key" class="size-3" />
                {t("aiSection.noKeySetAnthropicApiKey", { name: props.saved.provider.name })}
              </Badge>
            }
          >
            <Badge tone="success">
              <Icon name="check" class="size-3" />
              {t("aiSection.keySet", { name: props.saved.provider.name })}
            </Badge>
          </Show>
        </DetailRow>
        <DetailRow label={t("aiSection.copilotAndAgents")}>
          <Mono>{props.saved.provider.model}</Mono>
        </DetailRow>
        <DetailRow label={t("aiSection.assistAndTranslation")}>
          <Mono>{props.saved.provider.fastModel}</Mono>
        </DetailRow>
        <DetailRow label={t("aiSection.embeddings")}>
          <Show
            when={props.saved.provider.embeddings}
            fallback={
              <span class="text-muted">{t("aiSection.notConfiguredSemanticSearchIsOff")}</span>
            }
          >
            {(provider) => <Mono>{provider()}</Mono>}
          </Show>
        </DetailRow>
        <DetailRow label={t("aiSection.usageDetailsKept")}>
          {t("aiSection.days", { retentionDays: props.saved.retentionDays })}
        </DetailRow>
      </dl>
    </Card>
  );
}

function BudgetForm(props: { saved: Settings; canWrite: boolean }) {
  const workspace = useWorkspace();
  const save = useConvexMutation(api.aiUsage.saveBudget);
  const [draft, setDraft] = createSignal(toDraft(props.saved));
  const [saving, setSaving] = createSignal(false);
  const [error, setError] = createSignal<string | null>(null);
  const [fieldErrors, setFieldErrors] = createSignal<FormErrors>({});
  const patch = (next: Partial<Draft>) => setDraft({ ...draft(), ...next });
  const dirty = () => JSON.stringify(draft()) !== JSON.stringify(toDraft(props.saved));

  const submit = async () => {
    setError(null);
    // Mirrors saveBudget: a negative limit would block every AI call, so it is an error, never 0.
    const invalid: FormErrors = {};
    for (const [name, value] of Object.entries(draft())) {
      if (value !== null && (!Number.isInteger(value) || value < 0)) {
        invalid[name] = t("aiSection.useAWholeNumberOf0OrMore");
      }
    }
    setFieldErrors(invalid);
    if (Object.keys(invalid).length > 0) return;
    setSaving(true);
    try {
      await save({ projectId: workspace().project._id, ...draft() });
      toast(t("aiSection.savedAiBudgets"));
    } catch (cause) {
      const appError = toAppError(cause);
      const byField = fieldErrorsOf(appError);
      setFieldErrors(byField);
      if (Object.keys(byField).length === 0) setError(appError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      class="flex flex-col gap-5"
      aria-label={t("aiSection.aiBudgets")}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Card
        title={t("aiSection.budgetsAndLimits")}
        description={t("aiSection.leaveAFieldEmptyForNo")}
      >
        <div class="grid gap-x-6 gap-y-5 md:grid-cols-2">
          <NumberField
            label={t("aiSection.monthlyBudgetTokens")}
            description={t("aiSection.forTheWholeProjectPerCalendar")}
            disabled={!props.canWrite}
            error={fieldErrors().monthlyTokens}
            value={draft().monthlyTokens}
            onValueChange={(monthlyTokens) => patch({ monthlyTokens })}
          />
          <NumberField
            label={t("aiSection.dailyAllowancePerPersonTokens")}
            description={t("aiSection.whatEachMemberMayUsePer")}
            disabled={!props.canWrite}
            error={fieldErrors().userDailyTokens}
            value={draft().userDailyTokens}
            onValueChange={(userDailyTokens) => patch({ userDailyTokens })}
          />
          <NumberField
            label={t("aiSection.monthlyBudgetPerAgentTokens")}
            description={t("aiSection.forEachContentAgentsRunsPer")}
            disabled={!props.canWrite}
            error={fieldErrors().agentMonthlyTokens}
            value={draft().agentMonthlyTokens}
            onValueChange={(agentMonthlyTokens) => patch({ agentMonthlyTokens })}
          />
          <NumberField
            label={t("aiSection.requestsPerPersonPerMinute")}
            description={t("aiSection.emptyTheDeploymentsDefault0Turns", {
              defaultUserPerMinute: props.saved.defaultUserPerMinute,
            })}
            disabled={!props.canWrite}
            error={fieldErrors().userPerMinute}
            value={draft().userPerMinute}
            onValueChange={(userPerMinute) => patch({ userPerMinute })}
          />
        </div>
      </Card>
      <FormError message={error()} />
      <Show when={props.canWrite}>
        <div class="flex items-center justify-end gap-3">
          <Show when={dirty()}>
            <span class="text-xs text-muted">{t("common.unsavedChanges")}</span>
            <Button variant="ghost" onClick={() => setDraft(toDraft(props.saved))}>
              {t("common.discard")}
            </Button>
          </Show>
          <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
            {t("aiSection.saveAiBudgets")}
          </Button>
        </div>
      </Show>
    </form>
  );
}
