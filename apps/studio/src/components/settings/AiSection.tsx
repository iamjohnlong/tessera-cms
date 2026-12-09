import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import { Badge, Button, Card, Icon, NumberField, RelativeTime } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, Loading, Show } from "solid-js";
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

const tokens = (value: number) => new Intl.NumberFormat().format(value);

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
      title="AI"
      description="Budgets and limits for this project's AI features (AI Assist, translation, the Copilot, content agents and semantic search), and how AI is set up on this deployment. Budgets count input and output tokens."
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
      title="This month"
      description="Usage against the monthly budget, across every environment."
      actions={
        <Link
          to="/projects/$slug/settings"
          params={{ slug: workspace().project.slug }}
          search={(prev) => ({ ...prev, section: "usage" })}
          class="link text-[0.8125rem]"
        >
          Usage by day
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
              <Show when={props.saved.monthlyTokens !== null} fallback="tokens, no monthly budget">
                of {tokens(props.saved.monthlyTokens ?? 0)} tokens
              </Show>
            </span>
          </p>
          <span class="text-xs text-muted">
            Resets <RelativeTime time={props.saved.monthResetsAt} />
          </span>
        </div>
        <Show when={share() !== null}>
          <div
            class="h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-white/10"
            role="progressbar"
            aria-label="Monthly budget used"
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
          You've used {tokens(props.saved.usedTodayByYou)} tokens today
          <Show when={props.saved.userDailyTokens !== null}>
            {" "}
            of your {tokens(props.saved.userDailyTokens ?? 0)} daily allowance
          </Show>
          . Owners get a notification at 80% of the monthly budget.
        </p>
      </div>
    </Card>
  );
}

function ProviderCard(props: { saved: Settings }) {
  return (
    <Card
      title="Provider"
      description="Set on the Convex deployment by its owner; keys are never shown."
      flush
    >
      <dl class="m-0 divide-y divide-line">
        <DetailRow label="Provider">
          <Show
            when={props.saved.provider.keySet}
            fallback={
              <Badge tone="warning">
                <Icon name="key" class="size-3" />
                No {props.saved.provider.name} key: set ANTHROPIC_API_KEY
              </Badge>
            }
          >
            <Badge tone="success">
              <Icon name="check" class="size-3" />
              {props.saved.provider.name} key set
            </Badge>
          </Show>
        </DetailRow>
        <DetailRow label="Copilot and agents">
          <Mono>{props.saved.provider.model}</Mono>
        </DetailRow>
        <DetailRow label="Assist and translation">
          <Mono>{props.saved.provider.fastModel}</Mono>
        </DetailRow>
        <DetailRow label="Embeddings">
          <Show
            when={props.saved.provider.embeddings}
            fallback={<span class="text-muted">Not configured: semantic search is off</span>}
          >
            {(provider) => <Mono>{provider()}</Mono>}
          </Show>
        </DetailRow>
        <DetailRow label="Usage details kept">{props.saved.retentionDays} days</DetailRow>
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
    setSaving(true);
    setError(null);
    setFieldErrors({});
    try {
      await save({ projectId: workspace().project._id, ...draft() });
      toast("Saved AI budgets");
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
      aria-label="AI budgets"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Card
        title="Budgets and limits"
        description="Leave a field empty for no limit. A call is refused once a budget is used up; the call that crosses it still finishes."
      >
        <div class="grid gap-x-6 gap-y-5 md:grid-cols-2">
          <NumberField
            label="Monthly budget (tokens)"
            description="For the whole project, per calendar month (UTC)."
            disabled={!props.canWrite}
            error={fieldErrors().monthlyTokens}
            value={draft().monthlyTokens}
            onValueChange={(monthlyTokens) => patch({ monthlyTokens })}
            step={1000}
          />
          <NumberField
            label="Daily allowance per person (tokens)"
            description="What each member may use per day (UTC)."
            disabled={!props.canWrite}
            error={fieldErrors().userDailyTokens}
            value={draft().userDailyTokens}
            onValueChange={(userDailyTokens) => patch({ userDailyTokens })}
            step={1000}
          />
          <NumberField
            label="Monthly budget per agent (tokens)"
            description="For each content agent's runs, per month."
            disabled={!props.canWrite}
            error={fieldErrors().agentMonthlyTokens}
            value={draft().agentMonthlyTokens}
            onValueChange={(agentMonthlyTokens) => patch({ agentMonthlyTokens })}
            step={1000}
          />
          <NumberField
            label="Requests per person per minute"
            description={`Empty: the deployment's default (${props.saved.defaultUserPerMinute}). 0 turns the limit off.`}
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
            <span class="text-xs text-muted">Unsaved changes</span>
            <Button variant="ghost" onClick={() => setDraft(toDraft(props.saved))}>
              Discard
            </Button>
          </Show>
          <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
            Save AI budgets
          </Button>
        </div>
      </Show>
    </form>
  );
}
