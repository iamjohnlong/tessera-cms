import type { JSX } from "@solidjs/web";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  PROJECT_TEMPLATES,
  planSchemaImport,
  type SchemaImportItem,
  type SchemaImportKind,
  type SchemaImportResolution,
  type SchemaSnapshot,
  templateSchema,
} from "@tessera/core";
import { Badge, CheckboxControl, Icon, type IconName, SelectField, Skeleton } from "@tessera/ui";
import { Input } from "@ui-sdk/solid/input";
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
import { toast } from "@ui-sdk/solid/toast";
import { createMemo, createSignal, For, Loading, Show, snapshot } from "solid-js";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import { IssueList } from "./schemaEdit";
import { FormSection, SchemaDrawer } from "./schemaUi";

/**
 * "Import schema…" (MOD-12): pick models, components, enumerations and taxonomies from a starter
 * template or another environment you can read; what they need comes along. Names taken here are
 * renamed with a suffix (or as typed), or merged into the existing element when the shapes agree.
 * The result is a draft changeset, reviewed under Proposed changes (convex/schemaImport.ts).
 */

type SourceKind = "template" | "environment";

const TEMPLATES = PROJECT_TEMPLATES.filter((template) => template.id !== "blank");

const KIND_GROUPS: { kind: SchemaImportKind; label: string; icon: IconName }[] = [
  { kind: "model", label: "Models", icon: "database" },
  { kind: "singleton", label: "Singletons", icon: "fileText" },
  { kind: "component", label: "Components", icon: "box" },
  { kind: "enumeration", label: "Enumerations", icon: "list" },
  { kind: "taxonomy", label: "Taxonomies", icon: "layers" },
];

export function ImportSchemaDrawer() {
  const workspace = useWorkspace();
  const propose = useConvexMutation(api.schemaImport.propose);
  const [open, setOpen] = createSignal(false);
  const [sourceKind, setSourceKind] = createSignal<SourceKind>("template");
  const [templateId, setTemplateId] = createSignal(TEMPLATES[0]?.id ?? "blog");
  const [environmentId, setEnvironmentId] = createSignal<Id<"environments"> | null>(null);
  const [selection, setSelection] = createSignal<string[]>([]);
  const [resolutions, setResolutions] = createSignal<Record<string, SchemaImportResolution>>({});
  const [issues, setIssues] = createSignal<string[]>([]);
  const [busy, setBusy] = createSignal(false);
  // A template's schema gets fresh ids once per choice, so the plan stays stable while picking.
  const templateSnapshot = createMemo(() => {
    const template = TEMPLATES.find((candidate) => candidate.id === templateId());
    return template ? templateSchema(template) : null;
  });
  const resetPicks = () => {
    setSelection([]);
    setResolutions({});
    setIssues([]);
  };

  const submit = async () => {
    const environment = environmentId();
    setBusy(true);
    try {
      await propose({
        environmentId: workspace().environment._id,
        source:
          sourceKind() === "template" || !environment
            ? { template: templateId() }
            : { environmentId: environment },
        items: selection(),
        resolutions: snapshot(resolutions()),
      });
      toast("Import proposed", { description: "Review and apply it under Proposed changes." });
      setOpen(false);
    } catch (error) {
      const appError = toAppError(error);
      const details = Array.isArray(appError.details) ? appError.details : [];
      setIssues(
        details.length > 0
          ? details.map((issue) =>
              typeof issue === "object" && issue !== null && "message" in issue
                ? String(issue.message)
                : String(issue),
            )
          : [appError.message],
      );
    } finally {
      setBusy(false);
    }
  };

  const planner = (source: SchemaSnapshot) => (
    <ImportPlanner
      source={source}
      selection={selection()}
      onSelectionChange={(next) => setSelection(next)}
      resolutions={resolutions()}
      onResolutionsChange={(next) => setResolutions(next)}
    />
  );

  return (
    <SchemaDrawer
      trigger={
        <>
          <Icon name="upload" class="size-3.5" />
          <span class="flex-1 text-left">Import schema…</span>
        </>
      }
      triggerLabel="Import schema"
      triggerVariant="ghost"
      triggerSize="sm"
      triggerClass="w-full justify-start gap-2"
      wide
      title="Import schema"
      description="Copy models from a starter template or another environment. Copies are independent: they get new ids."
      icon={
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-canvas text-muted">
          <Icon name="upload" class="size-[18px]" />
        </span>
      }
      open={open()}
      onOpenChange={(next) => {
        if (next) resetPicks();
        setOpen(next);
      }}
      onSubmit={() => void submit()}
      submitLabel="Propose changes"
      submitting={busy()}
      submitDisabled={selection().length === 0}
    >
      <FormSection title="Source">
        <SegmentedControl<SourceKind>
          aria-label="Import from"
          class="w-full"
          value={sourceKind()}
          onValueChange={(value) => {
            if (!value) return;
            setSourceKind(value);
            resetPicks();
          }}
        >
          <SegmentedControlIndicator />
          <SegmentedControlItem value="template" class="h-[1.625rem] flex-1 gap-1.5 px-2.5">
            <Icon name="layoutGrid" class="size-3.5" />
            Starter template
          </SegmentedControlItem>
          <SegmentedControlItem value="environment" class="h-[1.625rem] flex-1 gap-1.5 px-2.5">
            <Icon name="database" class="size-3.5" />
            Another project
          </SegmentedControlItem>
        </SegmentedControl>
        <Show
          when={sourceKind() === "environment"}
          fallback={
            <SelectField
              label="Template"
              options={TEMPLATES.map((template) => ({ value: template.id, label: template.name }))}
              value={templateId()}
              onValueChange={(value) => {
                if (!value) return;
                setTemplateId(value);
                resetPicks();
              }}
              description={TEMPLATES.find((template) => template.id === templateId())?.description}
            />
          }
        >
          <Loading fallback={<Skeleton class="h-16 w-full" />}>
            <EnvironmentPicker
              environmentId={environmentId()}
              onChange={(next) => {
                setEnvironmentId(next);
                resetPicks();
              }}
            />
          </Loading>
        </Show>
      </FormSection>
      <Show
        when={sourceKind() === "environment"}
        fallback={<Show when={templateSnapshot()}>{(source) => planner(source())}</Show>}
      >
        <Show when={environmentId()}>
          {(id) => (
            <Loading fallback={<Skeleton class="h-40 w-full" />}>
              <EnvironmentSource environmentId={id()}>{planner}</EnvironmentSource>
            </Loading>
          )}
        </Show>
      </Show>
      <IssueList issues={issues()} />
    </SchemaDrawer>
  );
}

/** A project, then one of its environments (not this one). */
function EnvironmentPicker(props: {
  environmentId: Id<"environments"> | null;
  onChange: (environmentId: Id<"environments"> | null) => void;
}) {
  const workspace = useWorkspace();
  const projects = useQuery(() => convexQuery(api.projects.list, {}));
  const [projectId, setProjectId] = createSignal<Id<"projects"> | null>(null);
  const environments = useQuery(() => {
    const id = projectId();
    return convexQuery(api.environments.listByProject, id ? { projectId: id } : "skip");
  });
  const choices = () =>
    (environments.data ?? []).filter(
      (environment) => environment._id !== workspace().environment._id,
    );
  return (
    <div class="grid grid-cols-2 gap-3">
      <SelectField
        label="Project"
        options={projects.data.map((project) => ({ value: project._id, label: project.name }))}
        value={projectId()}
        onValueChange={(value) => {
          const project = projects.data.find((candidate) => candidate._id === value);
          setProjectId(project?._id ?? null);
          props.onChange(null);
        }}
      />
      <SelectField
        label="Environment"
        placeholder={projectId() ? "Choose…" : "Choose a project first"}
        disabled={!projectId()}
        options={choices().map((environment) => ({
          value: environment._id,
          label: environment.displayName,
        }))}
        value={props.environmentId}
        onValueChange={(value) =>
          props.onChange(choices().find((environment) => environment._id === value)?._id ?? null)
        }
      />
    </div>
  );
}

/** Loads an environment's schema, then renders `children` with it. */
function EnvironmentSource(props: {
  environmentId: Id<"environments">;
  children: (source: SchemaSnapshot) => JSX.Element;
}) {
  const schema = useQuery(() =>
    convexQuery(api.models.getSnapshot, { environmentId: props.environmentId }),
  );
  return <>{props.children(schema.data.snapshot)}</>;
}

/** The item tree with checkboxes, the conflicts to resolve and what the import will do. */
function ImportPlanner(props: {
  source: SchemaSnapshot;
  selection: string[];
  onSelectionChange: (selection: string[]) => void;
  resolutions: Record<string, SchemaImportResolution>;
  onResolutionsChange: (resolutions: Record<string, SchemaImportResolution>) => void;
}) {
  const workspace = useWorkspace();
  const plan = createMemo(() =>
    props.selection.length > 0
      ? planSchemaImport(
          snapshot(props.source),
          snapshot(workspace().snapshot),
          props.selection,
          snapshot(props.resolutions),
        )
      : null,
  );
  const itemOf = (apiId: string) => plan()?.items.find((item) => item.apiId === apiId);
  const elements = (): {
    kind: SchemaImportKind;
    apiId: string;
    displayName: string;
    detail: string;
  }[] => [
    ...props.source.models.map((model) => ({
      kind: model.kind,
      apiId: model.apiId,
      displayName: model.displayName,
      detail: `${model.fields.length} fields`,
    })),
    ...props.source.enumerations.map((enumeration) => ({
      kind: "enumeration" as const,
      apiId: enumeration.apiId,
      displayName: enumeration.displayName,
      detail: `${enumeration.values.length} values`,
    })),
    ...(props.source.taxonomies ?? []).map((taxonomy) => ({
      kind: "taxonomy" as const,
      apiId: taxonomy.apiId,
      displayName: taxonomy.displayName,
      detail: "terms aren't copied",
    })),
  ];
  const conflicts = () => plan()?.items.filter((item) => item.conflict) ?? [];
  const toggle = (apiId: string, checked: boolean) =>
    props.onSelectionChange(
      checked
        ? [...props.selection, apiId]
        : props.selection.filter((selected) => selected !== apiId),
    );

  return (
    <>
      <FormSection
        title="Items"
        description="Pick what to import. What they reference (models, components, enumerations) comes along."
      >
        <div class="flex flex-col gap-4">
          <For each={KIND_GROUPS.filter((group) => elements().some((e) => e.kind === group.kind))}>
            {(group) => (
              <fieldset class="m-0 flex flex-col gap-1 border-0 p-0">
                <legend class="mb-1 flex items-center gap-1.5 text-xs font-medium text-muted">
                  <Icon name={group.icon} class="size-3.5" />
                  {group.label}
                </legend>
                <For each={elements().filter((element) => element.kind === group.kind)}>
                  {(element) => {
                    const item = () => itemOf(element.apiId);
                    const picked = () => props.selection.includes(element.apiId);
                    const pulled = () => !picked() && item() !== undefined;
                    return (
                      <div class="flex items-center gap-2.5 rounded-md px-2 py-1.5 hover:bg-canvas/60">
                        <CheckboxControl
                          label={`Import ${element.displayName}`}
                          checked={picked() || pulled()}
                          disabled={pulled()}
                          onCheckedChange={(checked) => toggle(element.apiId, checked)}
                        />
                        <span class="flex min-w-0 flex-1 flex-col">
                          <span class="truncate text-[0.8125rem] font-medium">
                            {element.displayName}
                            <span class="ml-1.5 font-mono text-xs font-normal text-muted">
                              {element.apiId}
                            </span>
                          </span>
                          <span class="truncate text-xs text-muted">
                            {pulled()
                              ? `Needed by ${item()?.requiredBy.join(", ")}`
                              : element.detail}
                          </span>
                        </span>
                        <Show when={item()?.conflict}>
                          <Badge tone="warning">Name taken</Badge>
                        </Show>
                      </div>
                    );
                  }}
                </For>
              </fieldset>
            )}
          </For>
        </div>
      </FormSection>
      <Show when={conflicts().length > 0}>
        <FormSection
          title="Conflicts"
          description="These names are taken here. Rename the copy, or merge it into the existing one (adds only its missing fields or values)."
        >
          <ul class="m-0 flex list-none flex-col gap-2 p-0">
            <For each={conflicts()}>
              {(item) => (
                <ConflictRow
                  item={item}
                  resolution={props.resolutions[item.apiId]}
                  onChange={(resolution) =>
                    props.onResolutionsChange({ ...props.resolutions, [item.apiId]: resolution })
                  }
                />
              )}
            </For>
          </ul>
        </FormSection>
      </Show>
      <Show when={plan()}>
        {(result) => (
          <FormSection
            title="Plan"
            description="Proposed as one changeset; nothing changes until it's applied."
          >
            <ul
              aria-label="Import plan"
              class="m-0 flex list-none flex-col gap-px rounded-lg border border-line p-0 py-1.5"
            >
              <For each={result().items}>{(item) => <PlanLine item={item} />}</For>
            </ul>
            <IssueList issues={result().issues.map((issue) => `${issue.path}: ${issue.message}`)} />
          </FormSection>
        )}
      </Show>
    </>
  );
}

function ConflictRow(props: {
  item: SchemaImportItem;
  resolution: SchemaImportResolution | undefined;
  onChange: (resolution: SchemaImportResolution) => void;
}) {
  const merging = () => props.resolution?.action === "merge";
  const typed = () => (props.resolution?.action === "rename" ? (props.resolution.apiId ?? "") : "");
  return (
    <li class="flex flex-col gap-2 rounded-lg border border-line px-3.5 py-3">
      <div class="flex flex-wrap items-center gap-2 text-[0.8125rem]">
        <span class="font-medium">{props.item.displayName}</span>
        <span class="text-xs text-muted">
          {props.item.apiId} is taken by the {props.item.conflict?.existingKind}{" "}
          {props.item.conflict?.existingApiId} here
        </span>
      </div>
      <div class="flex flex-wrap items-center gap-2">
        <Select<"rename" | "merge">
          value={merging() ? "merge" : "rename"}
          onValueChange={(value) =>
            props.onChange(value === "merge" ? { action: "merge" } : { action: "rename" })
          }
          itemToLabel={(value) => (value === "merge" ? "Merge into existing" : "Rename the copy")}
        >
          <SelectTrigger
            aria-label={`Resolve ${props.item.apiId}`}
            class="h-8 w-48 text-[0.8125rem]"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="rename">Rename the copy</SelectItem>
            <SelectItem value="merge" disabled={!props.item.conflict?.mergeable}>
              Merge into existing
            </SelectItem>
          </SelectContent>
        </Select>
        <Show when={!merging()}>
          <Input
            aria-label={`New apiId for ${props.item.apiId}`}
            class="h-8 min-w-0 flex-1 font-mono text-[0.8125rem]"
            placeholder={props.item.targetApiId}
            value={typed()}
            onValueChange={(value) =>
              props.onChange(
                value.trim() ? { action: "rename", apiId: value.trim() } : { action: "rename" },
              )
            }
          />
        </Show>
      </div>
      <Show when={!props.item.conflict?.mergeable}>
        <p class="m-0 text-xs text-muted">Can't merge: {props.item.conflict?.reason}.</p>
      </Show>
    </li>
  );
}

const ACTION_MARKS = {
  create: {
    sign: "+",
    class: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
  },
  rename: {
    sign: "+",
    class: "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-300",
  },
  merge: {
    sign: "~",
    class: "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-300",
  },
} as const;

function PlanLine(props: { item: SchemaImportItem }) {
  const text = () => {
    const { item } = props;
    if (item.action === "create") return `${item.kind} ${item.apiId}`;
    if (item.action === "rename") return `${item.kind} ${item.apiId} as ${item.targetApiId}`;
    return `${item.kind} ${item.apiId} into ${item.targetApiId}: ${
      item.adds.length > 0 ? `adds ${item.adds.join(", ")}` : "nothing to add"
    }`;
  };
  return (
    <li class="flex items-start gap-2.5 px-3 py-1 font-mono text-xs">
      <span
        class={`flex size-4 shrink-0 items-center justify-center rounded font-semibold ${ACTION_MARKS[props.item.action].class}`}
      >
        {ACTION_MARKS[props.item.action].sign}
      </span>
      <span class="min-w-0 flex-1 break-words text-ink">{text()}</span>
      <Show when={!props.item.selected}>
        <span class="shrink-0 font-sans text-muted">needed</span>
      </Show>
    </li>
  );
}
