import { useQuery } from "@tanstack/solid-query";
import { Link, useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import {
  Badge,
  Button,
  Card,
  Icon,
  RelativeTime,
  SelectField,
  SwitchField,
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
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { createForm } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  FormError,
  FormGroup,
  Mono,
  RowMenu,
  RowsSkeleton,
} from "../settings/parts";
import { CompareSheet } from "./CompareSheet";
import { Sheet } from "./Sheet";

type Overview = FunctionReturnType<typeof api.environments.overview>;
export type EnvironmentRow = Overview["environments"][number];
type Clone = NonNullable<EnvironmentRow["clone"]>;

/** What the environment sheet does: make a new one (empty or a copy) or rename one. */
type SheetState =
  | { kind: "new"; sourceId: EnvironmentRow["_id"] | "" }
  | { kind: "rename"; environment: EnvironmentRow };

/** The phases of a clone with content, in order, as the progress card names them. */
const PHASES: { phase: Clone["phase"]; label: string }[] = [
  {
    phase: "assets",
    get label() {
      return t("common.assets");
    },
  },
  {
    phase: "entries",
    get label() {
      return t("common.entries");
    },
  },
  {
    phase: "documents",
    get label() {
      return t("environmentsCard.contentAndVersions");
    },
  },
];

/**
 * The project's environments (ENV-01): create empty ones or clones, rename and delete them,
 * follow a clone's progress, and compare two environments' schemas (ENV-03).
 */
export function EnvironmentsCard() {
  const workspace = useWorkspace();
  const canEdit = () => workspace().permissions.includes("settings:write");
  const overview = useQuery(() =>
    convexQuery(api.environments.overview, { projectId: workspace().project._id }),
  );
  const [sheet, setSheet] = createSignal<SheetState | null>(null);
  const [comparing, setComparing] = createSignal(false);

  return (
    <>
      <Loading>
        <For
          each={(overview.data?.environments ?? []).flatMap((environment) =>
            environment.clone &&
            (environment.clone.status === "running" || environment.clone.status === "failed")
              ? [{ environment, clone: environment.clone }]
              : [],
          )}
          keyed={(row) => row.environment._id}
        >
          {(row) => <CloneProgress environment={row().environment} clone={row().clone} />}
        </For>
      </Loading>
      <Card
        title={t("common.environments")}
        description={t("environmentsCard.eachEnvironmentHasItsOwnSchema")}
        flush
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => setComparing(true)}>
              <Icon name="columns" class="size-4" />
              {t("environmentsCard.compare")}
            </Button>
            <Show when={canEdit()}>
              <Button size="sm" onClick={() => setSheet({ kind: "new", sourceId: "" })}>
                <Icon name="plus" class="size-4" />
                {t("environmentsCard.newEnvironment")}
              </Button>
            </Show>
          </>
        }
      >
        <Loading fallback={<RowsSkeleton rows={2} />}>
          <EnvironmentsTable
            environments={overview.data?.environments ?? []}
            onClone={(environment) => setSheet({ kind: "new", sourceId: environment._id })}
            onRename={(environment) => setSheet({ kind: "rename", environment })}
            onCompare={() => setComparing(true)}
          />
        </Loading>
      </Card>
      <Loading>
        <EnvironmentSheet
          state={sheet()}
          environments={overview.data?.environments ?? []}
          onClose={() => setSheet(null)}
        />
        <CompareSheet
          open={comparing()}
          onOpenChange={setComparing}
          environments={overview.data?.environments ?? []}
        />
      </Loading>
    </>
  );
}

function EnvironmentsTable(props: {
  environments: EnvironmentRow[];
  onClone: (environment: EnvironmentRow) => void;
  onRename: (environment: EnvironmentRow) => void;
  onCompare: () => void;
}) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const remove = useConvexMutation(api.environments.remove);
  const confirm = createConfirm<Confirmation>();
  const canEdit = () => workspace().permissions.includes("settings:write");
  const primary = () => props.environments.find((environment) => environment.isPrimary);

  const onDelete = async (environment: EnvironmentRow) => {
    const confirmed = await confirm({
      title: t("environmentsCard.delete", { displayName: environment.displayName }),
      description: t("environmentsCard.deletesItsSchemaEntriesAssetsSettings"),
      action: t("environmentsCard.deleteEnvironment"),
    });
    if (!confirmed) return;
    try {
      await remove({ environmentId: environment._id });
      toast(t("environmentsCard.environmentDeleted"), { description: environment.displayName });
      if (environment._id === workspace().environment._id) {
        void navigate({
          to: "/projects/$slug/settings",
          params: { slug: workspace().project.slug },
          search: { env: primary()?.apiId ?? "main", section: "general" },
        });
      }
    } catch (error) {
      toast(t("environmentsCard.couldntDeleteTheEnvironment"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <div class={tableClasses.scroller}>
      <table class={tableClasses.table} aria-label={t("common.environments")}>
        <thead class={tableClasses.head}>
          <tr>
            <th class={tableClasses.headCell}>{t("common.environment")}</th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
              {t("common.apiId")}
            </th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
              {t("environmentsCard.aliases")}
            </th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>
              {t("common.locales")}
            </th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
              {t("common.schema")}
            </th>
            <th class={tableClasses.headCell}>
              <span class="sr-only">{t("common.actions")}</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <For each={props.environments} keyed={(environment) => environment._id}>
            {(environment) => (
              <tr class={tableClasses.row}>
                <td class={tableClasses.cell}>
                  <div class="flex flex-col gap-0.5">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                      <Link
                        to="/projects/$slug/settings"
                        params={{ slug: workspace().project.slug }}
                        search={{ env: environment().apiId, section: "general" }}
                        class="font-medium hover:text-brand"
                      >
                        {environment().displayName}
                      </Link>
                      <Show when={environment().isPrimary}>
                        <Badge tone="info">{t("environmentsCard.primary")}</Badge>
                      </Show>
                      <Show when={environment()._id === workspace().environment._id}>
                        <Badge tone="success">{t("environmentsCard.current")}</Badge>
                      </Show>
                    </div>
                    <Show when={environment().clone}>
                      {(clone) => (
                        <span class="text-xs text-muted">
                          {t("environmentsCard.clonedFrom", {
                            source: clone().source,
                            value: clone().includeContent
                              ? t("environmentsCard.withContent")
                              : t("environmentsCard.schemaOnly"),
                          })}
                          <Show when={clone().finishedAt}>
                            {(at) => (
                              <>
                                {" · "}
                                <RelativeTime time={at()} />
                              </>
                            )}
                          </Show>
                        </span>
                      )}
                    </Show>
                  </div>
                </td>
                <td class={`${tableClasses.cell} whitespace-nowrap ${tableClasses.hideBelow.sm}`}>
                  <Mono>{environment().apiId}</Mono>
                </td>
                <td class={`${tableClasses.cell} ${tableClasses.hideBelow.md}`}>
                  <div class="flex flex-wrap gap-1">
                    <For
                      each={environment().aliases}
                      fallback={<span class="text-[0.8125rem] text-muted">—</span>}
                    >
                      {(alias) => (
                        <Badge tone="info">
                          <Icon name="link" class="size-3" />
                          {alias}
                        </Badge>
                      )}
                    </For>
                  </div>
                </td>
                <td
                  class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.lg}`}
                >
                  {environment().locales.join(", ")}
                </td>
                <td
                  class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.md}`}
                >
                  {t("environmentsCard.version", { schemaVersion: environment().schemaVersion })}
                </td>
                <td class={`${tableClasses.cell} w-px`}>
                  <div class="flex justify-end">
                    <RowMenu
                      label={t("environmentsCard.actionsForEnvironment", {
                        displayName: environment().displayName,
                      })}
                    >
                      <MenuItem
                        onSelect={() =>
                          void navigate({
                            to: "/projects/$slug",
                            params: { slug: workspace().project.slug },
                            search: { env: environment().apiId },
                          })
                        }
                      >
                        <MenuItemIcon>
                          <Icon name="arrowRight" class="size-4" />
                        </MenuItemIcon>
                        {t("common.open")}
                      </MenuItem>
                      <MenuItem onSelect={() => props.onCompare()}>
                        <MenuItemIcon>
                          <Icon name="columns" class="size-4" />
                        </MenuItemIcon>
                        {t("environmentsCard.compareSchema")}
                      </MenuItem>
                      <Show when={canEdit()}>
                        <MenuItem
                          aria-label={t("environmentsCard.cloneEnvironment", {
                            displayName: environment().displayName,
                          })}
                          onSelect={() => props.onClone(environment())}
                        >
                          <MenuItemIcon>
                            <Icon name="copy" class="size-4" />
                          </MenuItemIcon>
                          {t("environmentsCard.clone")}
                        </MenuItem>
                        <MenuItem
                          aria-label={t("environmentsCard.renameEnvironment", {
                            displayName: environment().displayName,
                          })}
                          onSelect={() => props.onRename(environment())}
                        >
                          <MenuItemIcon>
                            <Icon name="pencil" class="size-4" />
                          </MenuItemIcon>
                          {t("common.rename")}
                        </MenuItem>
                        <Show when={!environment().isPrimary}>
                          <MenuSeparator />
                          <MenuItem
                            destructive
                            aria-label={t("environmentsCard.deleteEnvironment2", {
                              displayName: environment().displayName,
                            })}
                            data-agent-confirm={t(
                              "environmentsCard.deletesTheEnvironmentWithItsSchema",
                            )}
                            disabled={environment().aliases.length > 0}
                            onSelect={() => void onDelete(environment())}
                          >
                            <MenuItemIcon>
                              <Icon name="trash" class="size-4" />
                            </MenuItemIcon>
                            {environment().aliases.length > 0
                              ? t("environmentsCard.deleteAnAliasPointsHere")
                              : t("environmentsCard.deleteEnvironment")}
                          </MenuItem>
                        </Show>
                      </Show>
                    </RowMenu>
                  </div>
                </td>
              </tr>
            )}
          </For>
        </tbody>
      </table>
      <ConfirmDialog controller={confirm.controller} />
    </div>
  );
}

/** A running or failed clone: its phases, what it copied so far, and Resume when it stopped. */
function CloneProgress(props: { environment: EnvironmentRow; clone: Clone }) {
  const workspace = useWorkspace();
  const resume = useConvexMutation(api.environments.resumeClone);
  const phaseIndex = () => PHASES.findIndex((step) => step.phase === props.clone.phase);
  const failed = () => props.clone.status === "failed";
  const onResume = async () => {
    try {
      await resume({ cloneId: props.clone._id });
    } catch (error) {
      toast(t("environmentsCard.couldntResumeTheClone"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <Card>
      <div class="flex flex-col gap-4">
        <div class="flex items-start gap-3">
          <span
            class={`flex size-9 shrink-0 items-center justify-center rounded-lg border border-line ${failed() ? "bg-red-50 text-red-600 dark:bg-red-950/40 dark:text-red-400" : "bg-brand-soft text-brand"}`}
          >
            <Icon name={failed() ? "zap" : "copy"} class="size-4" />
          </span>
          <div class="flex min-w-0 flex-1 flex-col gap-0.5">
            <p class="m-0 text-[0.9375rem] font-semibold">
              {failed() ? t("environmentsCard.cloneStopped") : t("environmentsCard.cloning")}{" "}
              {props.clone.source} → {props.environment.displayName}
            </p>
            <p class="m-0 text-[0.8125rem] text-muted" aria-live="polite">
              <Trans
                message="environmentsCard.entriesDocumentsAssetsCopiedUpdated"
                values={{
                  entries: props.clone.copied.entries,
                  documents: props.clone.copied.documents,
                  assets: props.clone.copied.assets,
                  value: props.clone.includeVersions
                    ? t("environmentsCard.versions", { versions: props.clone.copied.versions })
                    : "",
                  relativeTime: <RelativeTime time={props.clone.updatedAt} />,
                }}
              />
            </p>
            <Show when={props.clone.error}>
              {(error) => (
                <p class="m-0 text-[0.8125rem] text-red-600 dark:text-red-400">{error()}</p>
              )}
            </Show>
          </div>
          <Show
            when={
              (failed() || props.clone.stalled) &&
              workspace().permissions.includes("settings:write")
            }
          >
            <Button size="sm" onClick={() => void onResume()}>
              {t("environmentsCard.resume")}
            </Button>
          </Show>
        </div>
        <ol
          class="m-0 grid list-none grid-cols-4 gap-2 p-0"
          aria-label={t("environmentsCard.cloneProgress")}
        >
          <li class="flex flex-col gap-1.5">
            <span class="h-1 rounded-full bg-brand" />
            <span class="text-xs text-muted">{t("environmentsCard.schemaAndSettings")}</span>
          </li>
          <For each={PHASES}>
            {(step, index) => (
              <li
                class="flex flex-col gap-1.5"
                aria-current={index() === phaseIndex() ? "step" : undefined}
              >
                <span
                  class={`h-1 rounded-full ${
                    index() < phaseIndex()
                      ? "bg-brand"
                      : index() === phaseIndex()
                        ? failed()
                          ? "bg-red-500"
                          : "animate-pulse bg-brand/60"
                        : "bg-line"
                  }`}
                />
                <span
                  class={`text-xs ${index() === phaseIndex() ? "font-medium text-ink" : "text-muted"}`}
                >
                  {step.label}
                </span>
              </li>
            )}
          </For>
        </ol>
      </div>
    </Card>
  );
}

interface EnvironmentFormValues extends Record<string, unknown> {
  sourceId: string;
  displayName: string;
  apiId: string;
  includeContent: boolean;
  includeVersions: boolean;
  includeFreezes: boolean;
}

/** An apiId from a name: lowercase letters, digits and dashes. */
const toApiId = (name: string) =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 32);

/** Creates an environment (empty or a clone), or renames one. */
function EnvironmentSheet(props: {
  state: SheetState | null;
  environments: EnvironmentRow[];
  onClose: () => void;
}) {
  const workspace = useWorkspace();
  const navigate = useNavigate();
  const create = useConvexMutation(api.environments.create);
  const clone = useConvexMutation(api.environments.clone);
  const update = useConvexMutation(api.environments.update);
  const [error, setError] = createSignal<string | null>(null);
  // The API ID follows the name until it's edited by hand.
  const [apiIdEdited, setApiIdEdited] = createSignal(false);
  const renaming = () => (props.state?.kind === "rename" ? props.state.environment : null);

  const form = createForm<EnvironmentFormValues>({
    defaultValues: {
      sourceId: "",
      displayName: "",
      apiId: "",
      includeContent: true,
      includeVersions: false,
      includeFreezes: false,
    },
    onSubmit: async (values) => {
      const target = renaming();
      try {
        if (target) {
          await update({
            environmentId: target._id,
            displayName: values.displayName,
            ...(target.isPrimary ? {} : { apiId: values.apiId.trim() }),
          });
          toast(t("environmentsCard.environmentRenamed"), { description: values.displayName });
          if (target._id === workspace().environment._id && values.apiId !== target.apiId) {
            void navigate({
              to: "/projects/$slug/settings",
              params: { slug: workspace().project.slug },
              search: { env: values.apiId.trim(), section: "general" },
            });
          }
        } else if (values.sourceId) {
          const source = props.environments.find((row) => row._id === values.sourceId);
          await clone({
            sourceEnvironmentId: source?._id ?? workspace().environment._id,
            apiId: values.apiId.trim(),
            displayName: values.displayName,
            includeContent: values.includeContent,
            includeVersions: values.includeContent && values.includeVersions,
            includeFreezes: values.includeFreezes,
          });
          toast(
            values.includeContent
              ? t("environmentsCard.cloningStarted")
              : t("environmentsCard.environmentCloned"),
            {
              description: `${source?.apiId ?? ""} → ${values.apiId.trim()}`,
            },
          );
        } else {
          await create({
            projectId: workspace().project._id,
            apiId: values.apiId.trim(),
            displayName: values.displayName,
          });
          toast(t("environmentsCard.environmentCreated"), { description: values.displayName });
        }
        props.onClose();
      } catch (cause) {
        const appError = toAppError(cause);
        const fieldErrors = fieldErrorsOf(appError);
        if (appError.code === "CONFLICT" || appError.message.includes("lowercase")) {
          form.setErrors({ apiId: appError.message });
          setError(null);
        } else {
          form.setErrors(fieldErrors);
          setError(Object.keys(fieldErrors).length > 0 ? null : appError.message);
        }
      }
    },
  });

  createEffect(
    () => props.state,
    (state) => {
      if (!state) return;
      setError(null);
      setApiIdEdited(state.kind === "rename");
      form.reset(
        state.kind === "rename"
          ? {
              sourceId: "",
              displayName: state.environment.displayName,
              apiId: state.environment.apiId,
              includeContent: false,
              includeVersions: false,
              includeFreezes: false,
            }
          : {
              sourceId: state.sourceId,
              displayName: "",
              apiId: "",
              includeContent: true,
              includeVersions: false,
              includeFreezes: false,
            },
      );
    },
  );

  const source = () => props.environments.find((row) => row._id === form.values().sourceId);
  const title = () => {
    const target = renaming();
    if (target) return t("environmentsCard.rename", { displayName: target.displayName });
    const from = source();
    return from
      ? t("environmentsCard.clone2", { displayName: from.displayName })
      : t("environmentsCard.newEnvironment");
  };

  return (
    <Sheet
      title={title()}
      description={
        renaming()
          ? t("environmentsCard.clientsThatNameTheEnvironmentBy")
          : t("environmentsCard.startEmptyOrCopyAnEnvironments")
      }
      open={props.state !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      onSubmit={() => void form.submit()}
      submitLabel={
        renaming()
          ? t("common.save")
          : form.values().sourceId
            ? t("environmentsCard.cloneEnvironment2")
            : t("environmentsCard.createEnvironment")
      }
      submitting={form.isSubmitting()}
    >
      <FormGroup title={t("common.environment")}>
        <Show when={!renaming()}>
          <SelectField
            label={t("environmentsCard.startFrom")}
            options={[
              { value: "", label: t("environmentsCard.emptyNoModelsOrContent") },
              ...props.environments.map((row) => ({
                value: row._id,
                label: t("environmentsCard.copyOf", {
                  displayName: row.displayName,
                  apiId: row.apiId,
                }),
              })),
            ]}
            value={form.values().sourceId}
            onValueChange={(value) => form.setValue("sourceId", value ?? "")}
          />
        </Show>
        <TextField
          label={t("common.name")}
          placeholder={t("environmentsCard.staging")}
          value={form.values().displayName}
          error={form.errors().displayName}
          onValueChange={(value) => {
            form.setValue("displayName", value);
            if (!apiIdEdited()) form.setValue("apiId", toApiId(value));
          }}
        />
        <TextField
          label={t("common.apiId")}
          description={t("environmentsCard.howApisAndTheStudiosEnv")}
          placeholder="staging"
          disabled={renaming()?.isPrimary === true}
          value={form.values().apiId}
          error={form.errors().apiId}
          onValueChange={(value) => {
            setApiIdEdited(true);
            form.setValue("apiId", value);
          }}
        />
      </FormGroup>
      <Show when={!renaming() && form.values().sourceId}>
        <FormGroup
          title={t("environmentsCard.whatToCopy")}
          description={t("environmentsCard.theSchemaLocalesStagesGlossaryBrand")}
        >
          <SwitchField
            label={t("common.content")}
            description={t("environmentsCard.entriesInEveryStageWithReferences")}
            checked={form.values().includeContent}
            onCheckedChange={(checked) => form.setValue("includeContent", checked)}
          />
          <SwitchField
            label={t("common.versionHistory")}
            description={t("environmentsCard.everyPublishedVersionOfEachEntry")}
            disabled={!form.values().includeContent}
            checked={form.values().includeContent && form.values().includeVersions}
            onCheckedChange={(checked) => form.setValue("includeVersions", checked)}
          />
          <SwitchField
            label={t("common.contentFreezes")}
            checked={form.values().includeFreezes}
            onCheckedChange={(checked) => form.setValue("includeFreezes", checked)}
          />
        </FormGroup>
      </Show>
      <FormError message={error()} />
    </Sheet>
  );
}
