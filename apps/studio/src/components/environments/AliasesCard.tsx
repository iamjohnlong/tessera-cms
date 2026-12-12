import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  RelativeTime,
  SelectField,
  TextField,
  tableClasses,
} from "@tessera-cms/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon, MenuSeparator } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  Mono,
  RowMenu,
  RowsSkeleton,
} from "../settings/parts";
import { Sheet } from "./Sheet";

type Overview = FunctionReturnType<typeof api.environments.overview>;
type Alias = Overview["aliases"][number];

/** What the alias sheet does: add an alias, or promote one to another environment. */
type SheetState = { kind: "new" } | { kind: "promote"; alias: Alias };

const ACTION_LABELS: Record<string, string> = {
  get create() {
    return t("common.created");
  },
  get promote() {
    return t("aliasesCard.promoted");
  },
  get rollback() {
    return t("aliasesCard.rolledBack");
  },
};

/**
 * Environment aliases (ENV-02): names like `production` that API clients and tokens use, each
 * pointing at one environment. Promote re-points an alias in one step; Roll back returns it to
 * where it pointed before.
 */
export function AliasesCard() {
  const workspace = useWorkspace();
  const canEdit = () => workspace().permissions.includes("settings:write");
  const overview = useQuery(() =>
    convexQuery(api.environments.overview, { projectId: workspace().project._id }),
  );
  const [sheet, setSheet] = createSignal<SheetState | null>(null);
  const [history, setHistory] = createSignal<Alias | null>(null);

  return (
    <Card
      title={t("aliasesCard.aliases")}
      description={t("aliasesCard.apiClientsAndTokensCanName")}
      flush
      actions={
        <Show when={canEdit()}>
          <Button size="sm" onClick={() => setSheet({ kind: "new" })}>
            <Icon name="plus" class="size-4" />
            {t("aliasesCard.newAlias")}
          </Button>
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton rows={1} />}>
        <AliasesTable
          aliases={overview.data?.aliases ?? []}
          onPromote={(alias) => setSheet({ kind: "promote", alias })}
          onHistory={setHistory}
        />
        <AliasSheet
          state={sheet()}
          environments={overview.data?.environments ?? []}
          onClose={() => setSheet(null)}
        />
        <Sheet
          title={t("aliasesCard.historyOf", { name: history()?.name ?? "" })}
          description={t("aliasesCard.everyTimeTheAliasWasCreated")}
          open={history() !== null}
          onOpenChange={(open) => {
            if (!open) setHistory(null);
          }}
        >
          <Show when={history()} keyed>
            {(alias) => (
              <Loading fallback={<RowsSkeleton rows={3} />}>
                <AliasHistory aliasId={alias.id} />
              </Loading>
            )}
          </Show>
        </Sheet>
      </Loading>
    </Card>
  );
}

function AliasesTable(props: {
  aliases: Alias[];
  onPromote: (alias: Alias) => void;
  onHistory: (alias: Alias) => void;
}) {
  const workspace = useWorkspace();
  const rollback = useConvexMutation(api.environments.rollback);
  const removeAlias = useConvexMutation(api.environments.removeAlias);
  const confirm = createConfirm<Confirmation>();
  const canEdit = () => workspace().permissions.includes("settings:write");

  const onRollback = async (alias: Alias) => {
    const confirmed = await confirm({
      title: t("aliasesCard.rollBackTo", {
        name: alias.name,
        previousEnvironment: alias.previousEnvironment,
      }),
      description: t("aliasesCard.requestsForAndTokensThatFollow", {
        name: alias.name,
        previousEnvironment: alias.previousEnvironment,
        environment: alias.environment,
      }),
      action: t("aliasesCard.rollBack"),
    });
    if (!confirmed) return;
    try {
      await rollback({ aliasId: alias.id });
      toast(t("aliasesCard.aliasRolledBack"), {
        description: `${alias.name} → ${alias.previousEnvironment}`,
      });
    } catch (error) {
      toast(t("aliasesCard.couldntRollBack"), { description: toAppError(error).message });
    }
  };

  const onDelete = async (alias: Alias) => {
    const confirmed = await confirm({
      title: t("aliasesCard.deleteTheAlias", { name: alias.name }),
      description: t("aliasesCard.requestsThatNameFailFromNow", {
        name: alias.name,
        environment: alias.environment,
      }),
      action: t("aliasesCard.deleteAlias"),
    });
    if (!confirmed) return;
    try {
      await removeAlias({ aliasId: alias.id });
      toast(t("aliasesCard.aliasDeleted"), { description: alias.name });
    } catch (error) {
      toast(t("aliasesCard.couldntDeleteTheAlias"), { description: toAppError(error).message });
    }
  };

  return (
    <Show
      when={props.aliases.length > 0}
      fallback={
        <EmptyState
          icon="link"
          title={t("aliasesCard.noAliasesYet")}
          description={t("aliasesCard.pointAnAliasLikeProductionAt")}
        />
      }
    >
      <div class={tableClasses.scroller}>
        <table class={tableClasses.table} aria-label={t("aliasesCard.aliases")}>
          <thead class={tableClasses.head}>
            <tr>
              <th class={tableClasses.headCell}>{t("aliasesCard.alias")}</th>
              <th class={tableClasses.headCell}>{t("aliasesCard.pointsTo")}</th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                {t("common.tokens")}
              </th>
              <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                {t("aliasesCard.changed")}
              </th>
              <th class={tableClasses.headCell}>
                <span class="sr-only">{t("common.actions")}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            <For each={props.aliases} keyed={(alias) => alias.id}>
              {(alias) => (
                <tr class={tableClasses.row}>
                  <td class={tableClasses.cell}>
                    <span class="inline-flex items-center gap-2 font-medium">
                      <Icon name="link" class="size-3.5 text-muted" />
                      {alias().name}
                    </span>
                  </td>
                  <td class={`${tableClasses.cell} whitespace-nowrap`}>
                    <div class="flex flex-col items-start gap-0.5">
                      <Badge tone="success">{alias().environment}</Badge>
                      <Show when={alias().previousEnvironment}>
                        {(previous) => (
                          <span class="text-xs text-muted">
                            {t("aliasesCard.before", { previous: previous() })}
                          </span>
                        )}
                      </Show>
                    </div>
                  </td>
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.md}`}
                  >
                    {alias().tokens}
                  </td>
                  <td
                    class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.sm}`}
                  >
                    <RelativeTime time={alias().updatedAt} />
                  </td>
                  <td class={`${tableClasses.cell} w-px whitespace-nowrap`}>
                    <div class="flex items-center justify-end gap-1">
                      <Show when={canEdit()}>
                        <div class="flex shrink-0 items-center gap-1">
                          <Show when={alias().previousEnvironment}>
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void onRollback(alias())}
                            >
                              <Icon name="history" class="size-4" />
                              <Trans
                                message="aliasesCard.rollBackTo2"
                                values={{
                                  name: alias().name,
                                  previousEnvironment: alias().previousEnvironment,
                                }}
                                tags={{
                                  span: (children) => <span class="sr-only">{children}</span>,
                                }}
                              />
                            </Button>
                          </Show>
                          <Button size="sm" onClick={() => props.onPromote(alias())}>
                            <Icon name="arrowUp" class="size-4" />
                            <Trans
                              message="aliasesCard.promote"
                              values={{ name: alias().name }}
                              tags={{ span: (children) => <span class="sr-only">{children}</span> }}
                            />
                          </Button>
                        </div>
                      </Show>
                      <RowMenu label={t("aliasesCard.actionsForAlias", { name: alias().name })}>
                        <MenuItem onSelect={() => props.onHistory(alias())}>
                          <MenuItemIcon>
                            <Icon name="history" class="size-4" />
                          </MenuItemIcon>
                          {t("common.history")}
                        </MenuItem>
                        <Show when={canEdit()}>
                          <MenuSeparator />
                          <MenuItem
                            destructive
                            aria-label={t("aliasesCard.deleteAlias2", { name: alias().name })}
                            data-agent-confirm={t("aliasesCard.deletesTheAliasRequestsNamingIt")}
                            onSelect={() => void onDelete(alias())}
                          >
                            <MenuItemIcon>
                              <Icon name="trash" class="size-4" />
                            </MenuItemIcon>
                            {t("aliasesCard.deleteAlias")}
                          </MenuItem>
                        </Show>
                      </RowMenu>
                    </div>
                  </td>
                </tr>
              )}
            </For>
          </tbody>
        </table>
      </div>
      <ConfirmDialog controller={confirm.controller} />
    </Show>
  );
}

function AliasHistory(props: { aliasId: Alias["id"] }) {
  const events = useQuery(() =>
    convexQuery(api.environments.aliasHistory, { aliasId: props.aliasId }),
  );
  return (
    <ol class="m-0 flex list-none flex-col gap-0 p-0" aria-label={t("aliasesCard.aliasHistory")}>
      <For each={events.data}>
        {(event) => (
          <li class="relative flex gap-3 pb-5 last:pb-0">
            <span class="relative z-10 mt-1 flex size-2.5 shrink-0 rounded-full bg-brand ring-4 ring-surface" />
            <div class="flex min-w-0 flex-col gap-0.5">
              <span class="text-sm font-medium">
                {ACTION_LABELS[event.action] ?? event.action}
                <span class="font-normal text-muted">
                  {event.from ? ` ${event.from} → ` : " → "}
                </span>
                <Mono>{event.to}</Mono>
              </span>
              <span class="text-xs text-muted">
                <RelativeTime time={event._creationTime} />
                {event.actorId.startsWith("token:") ? t("aliasesCard.byAnApiToken") : ""}
              </span>
            </div>
          </li>
        )}
      </For>
    </ol>
  );
}

/** Adds an alias, or promotes one: points it at another environment. */
function AliasSheet(props: {
  state: SheetState | null;
  environments: Overview["environments"];
  onClose: () => void;
}) {
  const promote = useConvexMutation(api.environments.promote);
  const [name, setName] = createSignal("");
  const [environmentId, setEnvironmentId] = createSignal("");
  const [error, setError] = createSignal<string | null>(null);
  const [submitting, setSubmitting] = createSignal(false);
  const promoting = () => (props.state?.kind === "promote" ? props.state.alias : null);

  createEffect(
    () => props.state,
    (state) => {
      if (!state) return;
      setError(null);
      setName(state.kind === "promote" ? state.alias.name : "");
      const other =
        state.kind === "promote"
          ? props.environments.find((row) => row._id !== state.alias.environmentId)
          : props.environments.find((row) => row.isPrimary);
      setEnvironmentId(other?._id ?? "");
    },
  );

  const target = () => props.environments.find((row) => row._id === environmentId());
  const onSubmit = async () => {
    const environment = target();
    if (!environment) {
      setError(t("aliasesCard.chooseAnEnvironment"));
      return;
    }
    setSubmitting(true);
    try {
      await promote({ name: name().trim(), environmentId: environment._id });
      toast(promoting() ? t("aliasesCard.aliasPromoted") : t("aliasesCard.aliasCreated"), {
        description: `${name().trim()} → ${environment.apiId}`,
      });
      props.onClose();
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Sheet
      title={
        promoting()
          ? t("aliasesCard.promote2", { name: promoting()?.name })
          : t("aliasesCard.newAlias")
      }
      description={
        promoting()
          ? t("aliasesCard.pointsAtPromotingRePointsIt", {
              name: promoting()?.name,
              environment: promoting()?.environment,
            })
          : t("aliasesCard.aNameApiClientsUseInstead")
      }
      open={props.state !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      onSubmit={() => void onSubmit()}
      submitLabel={promoting() ? t("aliasesCard.promote3") : t("aliasesCard.createAlias")}
      submitting={submitting()}
      submitDisabled={!target() || target()?._id === promoting()?.environmentId}
    >
      <Show when={!promoting()}>
        <TextField
          label={t("aliasesCard.alias")}
          description={t("aliasesCard.lowercaseLettersDigitsAndDashesNot")}
          placeholder="production"
          value={name()}
          onValueChange={setName}
        />
      </Show>
      <SelectField
        label={promoting() ? t("aliasesCard.promoteTo") : t("aliasesCard.pointsTo")}
        options={props.environments
          .filter((row) => row._id !== promoting()?.environmentId)
          .map((row) => ({ value: row._id, label: `${row.displayName} (${row.apiId})` }))}
        value={environmentId()}
        onValueChange={(value) => setEnvironmentId(value ?? "")}
      />
      <FormError message={error()} />
    </Sheet>
  );
}
