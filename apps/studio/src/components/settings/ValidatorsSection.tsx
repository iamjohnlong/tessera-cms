import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { EditorView } from "@codemirror/view";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Icon,
  RelativeTime,
  SwitchField,
  TextField,
  tableClasses,
} from "@tessera/ui";
import { createConfirm } from "@ui-sdk/solid/alert-dialog";
import {
  Drawer,
  DrawerBackdrop,
  DrawerClose,
  DrawerContent,
  DrawerTitle,
} from "@ui-sdk/solid/drawer";
import { MenuItem, MenuItemIcon } from "@ui-sdk/solid/menu";
import { Tabs, TabsList, TabsPanel, TabsTab } from "@ui-sdk/solid/tabs";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { CodeEditor } from "~/components/CodeEditor";
import { api } from "~/lib/convex";
import { fieldErrorsOf, toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";
import {
  type Confirmation,
  ConfirmDialog,
  CopyButton,
  FormError,
  RowMenu,
  RowsSkeleton,
  SettingsSection,
  ViewOnlyBadge,
} from "./parts";

type Validator = FunctionReturnType<typeof api.validators.list>[number];
type TestResult = FunctionReturnType<typeof api.validators.test>;

/** What a new validator starts with: the signature, and what it may return. */
const STARTER = `/** What a validator gets besides the value. */
interface Context {
  /** The whole entry as the API returns it, by field apiId. */
  entry: Record<string, unknown>;
  field: { apiId: string; displayName: string; type: string; list: boolean; path: string };
  model: string;
  locale: string;
  mode: "draft" | "publish";
}

/**
 * Return true when the value is fine, or a message saying what's wrong. A list field gets the
 * whole list; return [{ path: "[2]", message }] to point at one item.
 */
export function validate(value: unknown, context: Context) {
  if (typeof value === "string" && value.trim() !== value) {
    return \`\${context.field.displayName} can't start or end with spaces\`;
  }
  return true;
}
`;

const TAB_CLASS =
  "-mb-px inline-flex shrink-0 items-center gap-1.5 border-0 border-b-2 border-transparent bg-transparent px-0.5 pb-2.5 text-[0.8125rem] font-medium whitespace-nowrap text-muted transition-colors hover:text-ink aria-selected:border-brand aria-selected:text-ink";

/** Custom validators (FS-07, docs/CUSTOM-VALIDATORS.md): TypeScript checks fields can name. */
export function ValidatorsSection() {
  const workspace = useWorkspace();
  const canWrite = () => workspace().permissions.includes("schema:write");
  // The validator open in the drawer: "new" for one being written.
  const [editing, setEditing] = createSignal<Validator | "new" | null>(null);
  return (
    <SettingsSection
      id="validators"
      title="Validators"
      description={
        <>
          Checks of your own, in TypeScript, that fields can require on top of the built-in
          validations. They run on the server in a sandbox, with no network or other access, each
          time an entry is saved or published. Pick them in a field's settings under Custom
          validation.
        </>
      }
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="schema:write" />}>
          <Button variant="solid" onClick={() => setEditing("new")}>
            New validator
          </Button>
        </Show>
      }
    >
      <Loading fallback={<RowsSkeleton />}>
        <ValidatorList canWrite={canWrite()} onOpen={setEditing} />
      </Loading>
      <ValidatorDrawer
        validator={editing()}
        canWrite={canWrite()}
        onClose={() => setEditing(null)}
      />
    </SettingsSection>
  );
}

function ValidatorList(props: { canWrite: boolean; onOpen: (validator: Validator) => void }) {
  const workspace = useWorkspace();
  const list = useQuery(() =>
    convexQuery(api.validators.list, { environmentId: workspace().environment._id }),
  );
  const remove = useConvexMutation(api.validators.remove);
  const confirm = createConfirm<Confirmation>();

  const onRemove = async (validator: Validator) => {
    const confirmed = await confirm({
      title: `Delete ${validator.name}?`,
      description: "It's deleted with its earlier versions.",
      action: "Delete validator",
    });
    if (!confirmed) return;
    try {
      await remove({
        environmentId: workspace().environment._id,
        validatorId: validator.validatorId,
      });
      toast("Validator deleted", { description: validator.name });
    } catch (error) {
      toast("Couldn't delete the validator", { description: toAppError(error).message });
    }
  };

  return (
    <Card flush>
      <Show
        when={list.data.length > 0}
        fallback={
          <EmptyState
            icon="shield"
            title="No validators yet"
            description="Write a check in TypeScript, test it on sample values, then pick it in a field's settings."
          />
        }
      >
        <div class={tableClasses.scroller}>
          <table class={tableClasses.table} aria-label="Validators">
            <thead class={tableClasses.head}>
              <tr>
                <th class={tableClasses.headCell}>Name</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>Runs on</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Used by</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>Updated</th>
                <th class={tableClasses.headCell}>
                  <span class="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody>
              <For each={list.data}>
                {(validator) => (
                  <tr class={tableClasses.row}>
                    <td class={tableClasses.cell}>
                      <button
                        type="button"
                        class="flex min-w-0 flex-col items-start gap-0.5 border-0 bg-transparent p-0 text-left"
                        onClick={() => props.onOpen(validator)}
                      >
                        <span class="flex items-center gap-2 font-medium">
                          {validator.name}
                          <span class="text-xs font-normal text-muted">v{validator.revision}</span>
                        </span>
                        <Show when={validator.description}>
                          <span
                            class="max-w-md truncate text-xs text-muted"
                            title={validator.description}
                          >
                            {validator.description}
                          </span>
                        </Show>
                      </button>
                    </td>
                    <td class={`${tableClasses.cell} ${tableClasses.hideBelow.sm}`}>
                      <span class="flex flex-wrap gap-1">
                        <Show when={validator.runOn.draft}>
                          <Badge>Save</Badge>
                        </Show>
                        <Show when={validator.runOn.publish}>
                          <Badge tone="info">Publish</Badge>
                        </Show>
                      </span>
                    </td>
                    <td
                      class={`${tableClasses.cell} text-[0.8125rem] text-muted ${tableClasses.hideBelow.md}`}
                    >
                      <span
                        class="block max-w-56 truncate"
                        title={validator.usedBy.join(", ") || undefined}
                      >
                        {validator.usedBy.length > 0 ? validator.usedBy.join(", ") : "No fields"}
                      </span>
                    </td>
                    <td
                      class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.md}`}
                    >
                      <RelativeTime time={validator.updatedAt} />
                    </td>
                    <td class={`${tableClasses.cell} w-px`}>
                      <div class="flex justify-end">
                        <RowMenu label={`Actions for validator ${validator.name}`}>
                          <MenuItem onSelect={() => props.onOpen(validator)}>
                            <MenuItemIcon>
                              <Icon name={props.canWrite ? "pencil" : "eye"} class="size-4" />
                            </MenuItemIcon>
                            {props.canWrite ? "Edit" : "View"}
                          </MenuItem>
                          <MenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(validator.validatorId);
                              toast("Validator id copied");
                            }}
                          >
                            <MenuItemIcon>
                              <Icon name="copy" class="size-4" />
                            </MenuItemIcon>
                            Copy id
                          </MenuItem>
                          <Show when={props.canWrite}>
                            <MenuItem
                              destructive
                              disabled={validator.usedBy.length > 0}
                              aria-label={`Delete validator ${validator.name}`}
                              data-agent-confirm=""
                              onSelect={() => void onRemove(validator)}
                            >
                              <MenuItemIcon>
                                <Icon name="trash" class="size-4" />
                              </MenuItemIcon>
                              {validator.usedBy.length > 0 ? "In use: can't delete" : "Delete"}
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
      </Show>
      <ConfirmDialog controller={confirm.controller} />
    </Card>
  );
}

interface Draft {
  name: string;
  description: string;
  source: string;
  draft: boolean;
  publish: boolean;
}

const draftOf = (validator: Validator | "new"): Draft =>
  validator === "new"
    ? { name: "", description: "", source: STARTER, draft: true, publish: true }
    : {
        name: validator.name,
        description: validator.description ?? "",
        source: validator.source,
        draft: validator.runOn.draft,
        publish: validator.runOn.publish,
      };

/** A validator in a wide sheet: its settings and code, a test bench and its versions. */
function ValidatorDrawer(props: {
  validator: Validator | "new" | null;
  canWrite: boolean;
  onClose: () => void;
}) {
  return (
    <Drawer
      side="right"
      open={props.validator !== null}
      onOpenChange={(open) => !open && props.onClose()}
    >
      <DrawerBackdrop />
      <DrawerContent class="w-[min(56rem,95vw)] max-w-none gap-0 p-0">
        <Show when={props.validator} keyed>
          {(validator) => <ValidatorForm validator={validator} canWrite={props.canWrite} />}
        </Show>
      </DrawerContent>
    </Drawer>
  );
}

function ValidatorForm(props: { validator: Validator | "new"; canWrite: boolean }) {
  const workspace = useWorkspace();
  const save = useConvexMutation(api.validators.save);
  // The drawer edits a copy; the list may move on underneath (another save, a restore).
  const [draft, setDraft] = createSignal(draftOf(props.validator));
  const [validatorId, setValidatorId] = createSignal(
    props.validator === "new" ? null : props.validator.validatorId,
  );
  const [errors, setErrors] = createSignal<Record<string, string>>({});
  const [error, setError] = createSignal<string | null>(null);
  const [saving, setSaving] = createSignal(false);
  const [dirty, setDirty] = createSignal(false);
  const [tab, setTab] = createSignal("code");
  const set = (patch: Partial<Draft>) => {
    setDraft((current) => ({ ...current, ...patch }));
    setDirty(true);
  };

  const onSave = async () => {
    setSaving(true);
    setErrors({});
    setError(null);
    try {
      const { name, description, source } = draft();
      const id = await save({
        environmentId: workspace().environment._id,
        ...(validatorId() ? { validatorId: validatorId() ?? undefined } : {}),
        name,
        ...(description.trim() ? { description } : {}),
        source,
        runOn: { draft: draft().draft, publish: draft().publish },
      });
      setValidatorId(id);
      setDirty(false);
      toast("Validator saved", { description: name });
    } catch (cause) {
      const appError = toAppError(cause);
      const byField = fieldErrorsOf(appError);
      setErrors(byField);
      if (Object.keys(byField).length === 0) setError(appError.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <form
      class="flex h-full min-h-0 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        void onSave();
      }}
    >
      <header class="flex items-start gap-3 px-6 pt-5 pb-4">
        <span class="flex size-9 shrink-0 items-center justify-center rounded-lg border border-line bg-brand-soft text-brand">
          <Icon name="shield" class="size-[18px]" />
        </span>
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <DrawerTitle class="truncate text-[0.9375rem] font-semibold">
            {draft().name.trim() || (validatorId() ? "Validator" : "New validator")}
          </DrawerTitle>
          <p class="m-0 flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <Show
              when={validatorId()}
              fallback="TypeScript, run in a sandbox when entries are saved or published."
            >
              {(id) => (
                <>
                  {/* The id fields and schema as code name (`validations.custom`). */}
                  <span class="font-mono" title="Validator id">
                    {id()}
                  </span>
                  <CopyButton
                    value={id()}
                    label="Copy the validator id"
                    copied="Validator id copied"
                  />
                </>
              )}
            </Show>
          </p>
        </div>
      </header>
      <Tabs<string>
        value={tab()}
        onValueChange={(value) => value && setTab(value)}
        class="flex min-h-0 flex-1 flex-col"
      >
        <TabsList
          aria-label="Validator"
          class="flex shrink-0 gap-5 overflow-x-auto border-b border-line px-6"
        >
          <TabsTab value="code" class={TAB_CLASS}>
            Code
          </TabsTab>
          <TabsTab value="test" class={TAB_CLASS}>
            Test
          </TabsTab>
          <Show when={validatorId()}>
            <TabsTab value="versions" class={TAB_CLASS}>
              Versions
            </TabsTab>
          </Show>
        </TabsList>
        <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <TabsPanel value="code" class="flex flex-col gap-5">
            <div class="grid gap-4 md:grid-cols-2">
              <TextField
                label="Name"
                placeholder="ISBN check digit"
                value={draft().name}
                error={errors().name}
                disabled={!props.canWrite}
                onValueChange={(name) => set({ name })}
              />
              <TextField
                label="Description"
                placeholder="What it checks, for the people picking it"
                value={draft().description}
                disabled={!props.canWrite}
                onValueChange={(description) => set({ description })}
              />
            </div>
            <div class="flex flex-col divide-y divide-line rounded-lg border border-line">
              <div class="px-3.5 py-3">
                <SwitchField
                  label="Run on save"
                  description="A draft that fails can't be saved."
                  checked={draft().draft}
                  disabled={!props.canWrite}
                  onCheckedChange={(checked) => set({ draft: checked })}
                />
              </div>
              <div class="px-3.5 py-3">
                <SwitchField
                  label="Run on publish"
                  description="Its problems are listed with every other reason a publish fails."
                  checked={draft().publish}
                  disabled={!props.canWrite}
                  onCheckedChange={(checked) => set({ publish: checked })}
                />
              </div>
            </div>
            <div class="flex flex-col gap-1.5">
              <span class="text-sm font-medium">Code</span>
              <div class="h-[22rem] overflow-hidden rounded-lg border border-line bg-surface">
                <CodeEditor
                  label="Validator code"
                  value={draft().source}
                  onChange={(source) => set({ source })}
                  readOnly={!props.canWrite}
                  extensions={[javascript({ typescript: true }), EditorView.lineWrapping]}
                  class="h-full"
                />
              </div>
              <Show
                when={errors().source}
                fallback={
                  <p class="m-0 text-xs text-muted">
                    Export a function named <code class="font-mono">validate</code>. No imports,
                    network or timers; it has about 40 ms and 8 MB per call.
                  </p>
                }
              >
                <p role="alert" class="m-0 text-xs text-red-600 dark:text-red-400">
                  {errors().source}
                </p>
              </Show>
            </div>
            <FormError message={error()} />
          </TabsPanel>
          <TabsPanel value="test" class="flex flex-col gap-5">
            <TestBench source={draft().source} name={draft().name} />
          </TabsPanel>
          <Show when={validatorId()}>
            {(id) => (
              <TabsPanel value="versions" class="flex flex-col gap-3">
                <Loading fallback={<RowsSkeleton />}>
                  <Versions
                    validatorId={id()}
                    canWrite={props.canWrite}
                    onRestored={(version) => {
                      setDraft({
                        name: version.name,
                        description: version.description ?? "",
                        source: version.source,
                        draft: version.runOn.draft,
                        publish: version.runOn.publish,
                      });
                      setDirty(false);
                      setTab("code");
                    }}
                  />
                </Loading>
              </TabsPanel>
            )}
          </Show>
        </div>
      </Tabs>
      <footer class="flex items-center justify-end gap-2 border-t border-line bg-canvas/50 px-6 py-3.5">
        <Show when={dirty()}>
          <span class="mr-auto flex items-center gap-1.5 text-xs text-muted">
            <span class="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />
            Unsaved changes
          </span>
        </Show>
        <DrawerClose>Close</DrawerClose>
        <Show when={props.canWrite}>
          <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
            Save validator
          </Button>
        </Show>
      </footer>
    </form>
  );
}

/** Runs the code being edited on a sample value and entry, as a save or publish would. */
function TestBench(props: { source: string; name: string }) {
  const workspace = useWorkspace();
  const test = useConvexMutation(api.validators.test);
  const [value, setValue] = createSignal('"Hello "');
  const [entry, setEntry] = createSignal('{\n  "title": "Hello "\n}');
  const [mode, setMode] = createSignal<"draft" | "publish">("publish");
  const [result, setResult] = createSignal<TestResult | null>(null);
  const [error, setError] = createSignal<string | null>(null);
  const [running, setRunning] = createSignal(false);

  const run = async () => {
    setError(null);
    let parsedValue: unknown;
    let parsedEntry: unknown;
    try {
      parsedValue = JSON.parse(value());
      parsedEntry = JSON.parse(entry() || "{}");
    } catch {
      setError("The value and the entry must be JSON");
      return;
    }
    setRunning(true);
    try {
      setResult(
        await test({
          environmentId: workspace().environment._id,
          source: props.source,
          name: props.name.trim() || "This validator",
          value: parsedValue,
          context: { entry: parsedEntry, field: "value", mode: mode() },
        }),
      );
    } catch (cause) {
      setError(toAppError(cause).message);
    } finally {
      setRunning(false);
    }
  };

  return (
    <>
      <p class="m-0 text-[0.8125rem] text-muted">
        Runs the code as it is in the editor, saved or not, in the same sandbox and with the same
        limits as entries get. Nothing is saved.
      </p>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="flex flex-col gap-1.5">
          <span class="text-sm font-medium">Value (JSON)</span>
          <div class="h-40 overflow-hidden rounded-lg border border-line bg-surface">
            <CodeEditor
              label="Sample value"
              value={value()}
              onChange={setValue}
              extensions={[json()]}
              class="h-full"
            />
          </div>
        </div>
        <div class="flex flex-col gap-1.5">
          <span class="text-sm font-medium">Entry (JSON, context.entry)</span>
          <div class="h-40 overflow-hidden rounded-lg border border-line bg-surface">
            <CodeEditor
              label="Sample entry"
              value={entry()}
              onChange={setEntry}
              extensions={[json()]}
              class="h-full"
            />
          </div>
        </div>
      </div>
      <div class="flex flex-wrap items-center gap-4">
        <SwitchField
          label="As a publish"
          checked={mode() === "publish"}
          onCheckedChange={(checked) => setMode(checked ? "publish" : "draft")}
        />
        <Button class="ml-auto" disabled={running()} onClick={() => void run()}>
          <Icon name="zap" class="size-4" />
          Run test
        </Button>
      </div>
      <FormError message={error()} />
      <Show when={result()}>
        {(outcome) => (
          <section
            aria-label="Test result"
            class={`flex flex-col gap-2 rounded-lg border px-4 py-3 ${
              outcome().passed
                ? "border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                : "border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10"
            }`}
          >
            <div class="flex items-center gap-2 text-sm font-medium">
              <Icon name={outcome().passed ? "circleCheck" : "x"} class="size-4" />
              {outcome().passed ? "Passes" : "Fails"}
              <span class="ml-auto text-xs font-normal text-muted">{outcome().durationMs} ms</span>
            </div>
            <Show when={outcome().issues.length > 0}>
              <ul class="m-0 flex list-none flex-col gap-1 p-0 text-[0.8125rem]">
                <For each={outcome().issues}>
                  {(issue) => (
                    <li class="flex gap-2">
                      <code class="font-mono text-xs text-muted">{issue.path}</code>
                      <span>{issue.message}</span>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </section>
        )}
      </Show>
    </>
  );
}

type Version = FunctionReturnType<typeof api.validators.versions>[number];

/** Every saved version, newest first; an older one can be saved again as the newest. */
function Versions(props: {
  validatorId: string;
  canWrite: boolean;
  onRestored: (version: Version) => void;
}) {
  const workspace = useWorkspace();
  const versions = useQuery(() =>
    convexQuery(api.validators.versions, {
      environmentId: workspace().environment._id,
      validatorId: props.validatorId,
    }),
  );
  const restore = useConvexMutation(api.validators.restore);
  const [open, setOpen] = createSignal<number | null>(null);
  return (
    <ul class="m-0 flex list-none flex-col divide-y divide-line rounded-lg border border-line p-0">
      <For each={versions.data}>
        {(version, index) => (
          <li class="flex flex-col gap-2 px-4 py-3">
            <div class="flex flex-wrap items-center gap-2 text-sm">
              <span class="font-medium">Version {version.revision}</span>
              <Show when={index() === 0}>
                <Badge tone="success">Current</Badge>
              </Show>
              <span class="text-xs text-muted">
                <RelativeTime time={version.createdAt} />
              </span>
              <span class="ml-auto flex gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={open() === version.revision ? "true" : "false"}
                  onClick={() => {
                    setOpen(open() === version.revision ? null : version.revision);
                  }}
                >
                  {open() === version.revision ? "Hide code" : "Show code"}
                </Button>
                <Show when={props.canWrite && index() > 0}>
                  <Button
                    size="sm"
                    onClick={async () => {
                      try {
                        await restore({
                          environmentId: workspace().environment._id,
                          validatorId: props.validatorId,
                          revision: version.revision,
                        });
                        props.onRestored(version);
                        toast(`Version ${version.revision} restored`);
                      } catch (error) {
                        toast("Couldn't restore it", { description: toAppError(error).message });
                      }
                    }}
                  >
                    Restore
                  </Button>
                </Show>
              </span>
            </div>
            <Show when={open() === version.revision}>
              <pre class="m-0 max-h-72 overflow-auto rounded-md border border-line bg-canvas p-3 font-mono text-xs leading-5">
                {version.source}
              </pre>
            </Show>
          </li>
        )}
      </For>
    </ul>
  );
}
