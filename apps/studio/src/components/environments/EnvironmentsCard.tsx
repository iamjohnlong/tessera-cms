import { useQuery } from "@tanstack/solid-query";
import { Link, useNavigate } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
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
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import { MenuItem, MenuItemIcon, MenuSeparator } from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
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
  { phase: "assets", label: "Assets" },
  { phase: "entries", label: "Entries" },
  { phase: "documents", label: "Content and versions" },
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
        title="Environments"
        description="Each environment has its own schema, content, locales and API tokens. Clone one to try changes, then promote it with an alias."
        flush
        actions={
          <>
            <Button size="sm" variant="ghost" onClick={() => setComparing(true)}>
              <Icon name="columns" class="size-4" />
              Compare
            </Button>
            <Show when={canEdit()}>
              <Button size="sm" onClick={() => setSheet({ kind: "new", sourceId: "" })}>
                <Icon name="plus" class="size-4" />
                New environment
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
      title: `Delete ${environment.displayName}?`,
      description: `Deletes its schema, entries, assets, settings and the API tokens made for it. Other environments keep their own copies. This can't be undone.`,
      action: "Delete environment",
    });
    if (!confirmed) return;
    try {
      await remove({ environmentId: environment._id });
      toast("Environment deleted", { description: environment.displayName });
      if (environment._id === workspace().environment._id) {
        void navigate({
          to: "/projects/$slug/settings",
          params: { slug: workspace().project.slug },
          search: { env: primary()?.apiId ?? "main", section: "general" },
        });
      }
    } catch (error) {
      toast("Couldn't delete the environment", { description: toAppError(error).message });
    }
  };

  return (
    <div class={tableClasses.scroller}>
      <table class={tableClasses.table} aria-label="Environments">
        <thead class={tableClasses.head}>
          <tr>
            <th class={tableClasses.headCell}>Environment</th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>API ID</th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Aliases</th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.lg}`}>Locales</th>
            <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Schema</th>
            <th class={tableClasses.headCell}>
              <span class="sr-only">Actions</span>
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
                        <Badge tone="info">Primary</Badge>
                      </Show>
                      <Show when={environment()._id === workspace().environment._id}>
                        <Badge tone="success">Current</Badge>
                      </Show>
                    </div>
                    <Show when={environment().clone}>
                      {(clone) => (
                        <span class="text-xs text-muted">
                          Cloned from {clone().source}
                          {clone().includeContent ? " with content" : ", schema only"}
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
                  Version {environment().schemaVersion}
                </td>
                <td class={`${tableClasses.cell} w-px`}>
                  <div class="flex justify-end">
                    <RowMenu label={`Actions for environment ${environment().displayName}`}>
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
                        Open
                      </MenuItem>
                      <MenuItem onSelect={() => props.onCompare()}>
                        <MenuItemIcon>
                          <Icon name="columns" class="size-4" />
                        </MenuItemIcon>
                        Compare schema
                      </MenuItem>
                      <Show when={canEdit()}>
                        <MenuItem
                          aria-label={`Clone environment ${environment().displayName}`}
                          onSelect={() => props.onClone(environment())}
                        >
                          <MenuItemIcon>
                            <Icon name="copy" class="size-4" />
                          </MenuItemIcon>
                          Clone…
                        </MenuItem>
                        <MenuItem
                          aria-label={`Rename environment ${environment().displayName}`}
                          onSelect={() => props.onRename(environment())}
                        >
                          <MenuItemIcon>
                            <Icon name="pencil" class="size-4" />
                          </MenuItemIcon>
                          Rename…
                        </MenuItem>
                        <Show when={!environment().isPrimary}>
                          <MenuSeparator />
                          <MenuItem
                            destructive
                            aria-label={`Delete environment ${environment().displayName}`}
                            data-agent-confirm="Deletes the environment with its schema, content and tokens"
                            disabled={environment().aliases.length > 0}
                            onSelect={() => void onDelete(environment())}
                          >
                            <MenuItemIcon>
                              <Icon name="trash" class="size-4" />
                            </MenuItemIcon>
                            {environment().aliases.length > 0
                              ? "Delete (an alias points here)"
                              : "Delete environment"}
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
      toast("Couldn't resume the clone", { description: toAppError(error).message });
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
              {failed() ? "Clone stopped" : "Cloning"} {props.clone.source} →{" "}
              {props.environment.displayName}
            </p>
            <p class="m-0 text-[0.8125rem] text-muted" aria-live="polite">
              {props.clone.copied.entries} entries, {props.clone.copied.documents} documents,{" "}
              {props.clone.copied.assets} assets
              {props.clone.includeVersions ? `, ${props.clone.copied.versions} versions` : ""}{" "}
              copied
              {" · "}
              updated <RelativeTime time={props.clone.updatedAt} />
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
              Resume
            </Button>
          </Show>
        </div>
        <ol class="m-0 grid list-none grid-cols-4 gap-2 p-0" aria-label="Clone progress">
          <li class="flex flex-col gap-1.5">
            <span class="h-1 rounded-full bg-brand" />
            <span class="text-xs text-muted">Schema and settings</span>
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
          toast("Environment renamed", { description: values.displayName });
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
          toast(values.includeContent ? "Cloning started" : "Environment cloned", {
            description: `${source?.apiId ?? ""} → ${values.apiId.trim()}`,
          });
        } else {
          await create({
            projectId: workspace().project._id,
            apiId: values.apiId.trim(),
            displayName: values.displayName,
          });
          toast("Environment created", { description: values.displayName });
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
    if (target) return `Rename ${target.displayName}`;
    const from = source();
    return from ? `Clone ${from.displayName}` : "New environment";
  };

  return (
    <Sheet
      title={title()}
      description={
        renaming()
          ? "Clients that name the environment by its API ID need the new one; aliases and tokens keep working."
          : "Start empty, or copy an environment's schema and settings, with or without its content."
      }
      open={props.state !== null}
      onOpenChange={(open) => {
        if (!open) props.onClose();
      }}
      onSubmit={() => void form.submit()}
      submitLabel={
        renaming() ? "Save" : form.values().sourceId ? "Clone environment" : "Create environment"
      }
      submitting={form.isSubmitting()}
    >
      <FormGroup title="Environment">
        <Show when={!renaming()}>
          <SelectField
            label="Start from"
            options={[
              { value: "", label: "Empty (no models or content)" },
              ...props.environments.map((row) => ({
                value: row._id,
                label: `Copy of ${row.displayName} (${row.apiId})`,
              })),
            ]}
            value={form.values().sourceId}
            onValueChange={(value) => form.setValue("sourceId", value ?? "")}
          />
        </Show>
        <TextField
          label="Name"
          placeholder="Staging"
          value={form.values().displayName}
          error={form.errors().displayName}
          onValueChange={(value) => {
            form.setValue("displayName", value);
            if (!apiIdEdited()) form.setValue("apiId", toApiId(value));
          }}
        />
        <TextField
          label="API ID"
          description="How APIs and the Studio's ?env= name it: lowercase letters, digits and dashes. It can't be an alias's name."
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
          title="What to copy"
          description="The schema, locales, stages, glossary, brand kit, public access, workflows, preview URLs and shared views are always copied. Webhooks and API tokens aren't."
        >
          <SwitchField
            label="Content"
            description="Entries in every stage, with references pointing at the copies, and the asset library. Runs in the background."
            checked={form.values().includeContent}
            onCheckedChange={(checked) => form.setValue("includeContent", checked)}
          />
          <SwitchField
            label="Version history"
            description="Every published version of each entry."
            disabled={!form.values().includeContent}
            checked={form.values().includeContent && form.values().includeVersions}
            onCheckedChange={(checked) => form.setValue("includeVersions", checked)}
          />
          <SwitchField
            label="Content freezes"
            checked={form.values().includeFreezes}
            onCheckedChange={(checked) => form.setValue("includeFreezes", checked)}
          />
        </FormGroup>
      </Show>
      <FormError message={error()} />
    </Sheet>
  );
}
