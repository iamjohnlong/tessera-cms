import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { EditorView } from "@codemirror/view";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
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
} from "@tessera-cms/ui";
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
import { t } from "~/i18n";
import { Trans } from "~/i18n/Trans";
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
      title={t("common.validators")}
      description={t("validatorsSection.checksOfYourOwnInTypescript")}
      actions={
        <Show when={canWrite()} fallback={<ViewOnlyBadge permission="schema:write" />}>
          <Button variant="solid" onClick={() => setEditing("new")}>
            {t("validatorsSection.newValidator")}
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
      title: t("validatorsSection.delete", { name: validator.name }),
      description: t("validatorsSection.itsDeletedWithItsEarlierVersions"),
      action: t("validatorsSection.deleteValidator"),
    });
    if (!confirmed) return;
    try {
      await remove({
        environmentId: workspace().environment._id,
        validatorId: validator.validatorId,
      });
      toast(t("validatorsSection.validatorDeleted"), { description: validator.name });
    } catch (error) {
      toast(t("validatorsSection.couldntDeleteTheValidator"), {
        description: toAppError(error).message,
      });
    }
  };

  return (
    <Card flush>
      <Show
        when={list.data.length > 0}
        fallback={
          <EmptyState
            icon="shield"
            title={t("validatorsSection.noValidatorsYet")}
            description={t("validatorsSection.writeACheckInTypescriptTest")}
          />
        }
      >
        <div class={tableClasses.scroller}>
          <table class={tableClasses.table} aria-label={t("common.validators")}>
            <thead class={tableClasses.head}>
              <tr>
                <th class={tableClasses.headCell}>{t("common.name")}</th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.sm}`}>
                  {t("validatorsSection.runsOn")}
                </th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                  {t("common.usedBy")}
                </th>
                <th class={`${tableClasses.headCell} ${tableClasses.hideBelow.md}`}>
                  {t("common.updated")}
                </th>
                <th class={tableClasses.headCell}>
                  <span class="sr-only">{t("common.actions")}</span>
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
                        class="flex min-w-0 flex-col items-start gap-0.5 border-0 bg-transparent p-0 text-start"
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
                          <Badge>{t("common.save")}</Badge>
                        </Show>
                        <Show when={validator.runOn.publish}>
                          <Badge tone="info">{t("common.publish")}</Badge>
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
                        {validator.usedBy.length > 0
                          ? validator.usedBy.join(", ")
                          : t("validatorsSection.noFields")}
                      </span>
                    </td>
                    <td
                      class={`${tableClasses.cell} text-[0.8125rem] whitespace-nowrap text-muted ${tableClasses.hideBelow.md}`}
                    >
                      <RelativeTime time={validator.updatedAt} />
                    </td>
                    <td class={`${tableClasses.cell} w-px`}>
                      <div class="flex justify-end">
                        <RowMenu
                          label={t("validatorsSection.actionsForValidator", {
                            name: validator.name,
                          })}
                        >
                          <MenuItem onSelect={() => props.onOpen(validator)}>
                            <MenuItemIcon>
                              <Icon name={props.canWrite ? "pencil" : "eye"} class="size-4" />
                            </MenuItemIcon>
                            {props.canWrite ? t("common.edit") : t("validatorsSection.view")}
                          </MenuItem>
                          <MenuItem
                            onSelect={() => {
                              void navigator.clipboard.writeText(validator.validatorId);
                              toast(t("validatorsSection.validatorIdCopied"));
                            }}
                          >
                            <MenuItemIcon>
                              <Icon name="copy" class="size-4" />
                            </MenuItemIcon>
                            {t("validatorsSection.copyId")}
                          </MenuItem>
                          <Show when={props.canWrite}>
                            <MenuItem
                              destructive
                              disabled={validator.usedBy.length > 0}
                              aria-label={t("validatorsSection.deleteValidator2", {
                                name: validator.name,
                              })}
                              data-agent-confirm=""
                              onSelect={() => void onRemove(validator)}
                            >
                              <MenuItemIcon>
                                <Icon name="trash" class="size-4" />
                              </MenuItemIcon>
                              {validator.usedBy.length > 0
                                ? t("validatorsSection.inUseCantDelete")
                                : t("common.delete")}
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
      side="end"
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
      toast(t("validatorsSection.validatorSaved"), { description: name });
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
            {draft().name.trim() ||
              (validatorId()
                ? t("validatorsSection.validator")
                : t("validatorsSection.newValidator"))}
          </DrawerTitle>
          <p class="m-0 flex min-w-0 items-center gap-1.5 text-xs text-muted">
            <Show
              when={validatorId()}
              fallback={t("validatorsSection.typescriptRunInASandboxWhen")}
            >
              {(id) => (
                <>
                  {/* The id fields and schema as code name (`validations.custom`). */}
                  <span class="font-mono" title={t("validatorsSection.validatorId")}>
                    {id()}
                  </span>
                  <CopyButton
                    value={id()}
                    label={t("validatorsSection.copyTheValidatorId")}
                    copied={t("validatorsSection.validatorIdCopied")}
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
          aria-label={t("validatorsSection.validator")}
          class="flex shrink-0 gap-5 overflow-x-auto border-b border-line px-6"
        >
          <TabsTab value="code" class={TAB_CLASS}>
            {t("validatorsSection.code")}
          </TabsTab>
          <TabsTab value="test" class={TAB_CLASS}>
            {t("validatorsSection.test")}
          </TabsTab>
          <Show when={validatorId()}>
            <TabsTab value="versions" class={TAB_CLASS}>
              {t("common.versions")}
            </TabsTab>
          </Show>
        </TabsList>
        <div class="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          <TabsPanel value="code" class="flex flex-col gap-5">
            <div class="grid gap-4 md:grid-cols-2">
              <TextField
                label={t("common.name")}
                placeholder={t("validatorsSection.isbnCheckDigit")}
                value={draft().name}
                error={errors().name}
                disabled={!props.canWrite}
                onValueChange={(name) => set({ name })}
              />
              <TextField
                label={t("common.description")}
                placeholder={t("validatorsSection.whatItChecksForThePeople")}
                value={draft().description}
                disabled={!props.canWrite}
                onValueChange={(description) => set({ description })}
              />
            </div>
            <div class="flex flex-col divide-y divide-line rounded-lg border border-line">
              <div class="px-3.5 py-3">
                <SwitchField
                  label={t("validatorsSection.runOnSave")}
                  description={t("validatorsSection.aDraftThatFailsCantBe")}
                  checked={draft().draft}
                  disabled={!props.canWrite}
                  onCheckedChange={(checked) => set({ draft: checked })}
                />
              </div>
              <div class="px-3.5 py-3">
                <SwitchField
                  label={t("validatorsSection.runOnPublish")}
                  description={t("validatorsSection.itsProblemsAreListedWithEvery")}
                  checked={draft().publish}
                  disabled={!props.canWrite}
                  onCheckedChange={(checked) => set({ publish: checked })}
                />
              </div>
            </div>
            <div class="flex flex-col gap-1.5">
              <span class="text-sm font-medium">{t("validatorsSection.code")}</span>
              <div class="h-[22rem] overflow-hidden rounded-lg border border-line bg-surface">
                <CodeEditor
                  label={t("validatorsSection.validatorCode")}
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
                    <Trans
                      message="validatorsSection.exportAFunctionNamedValidateNo"
                      tags={{ code: (children) => <code class="font-mono">{children}</code> }}
                    />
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
          <span class="me-auto flex items-center gap-1.5 text-xs text-muted">
            <Trans
              message="validatorsSection.unsavedChanges"
              values={{
                span: <span class="size-1.5 rounded-full bg-amber-500" aria-hidden="true" />,
              }}
            />
          </span>
        </Show>
        <DrawerClose>{t("common.close")}</DrawerClose>
        <Show when={props.canWrite}>
          <Button type="submit" variant="solid" disabled={saving() || !dirty()}>
            {t("validatorsSection.saveValidator")}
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
      setError(t("validatorsSection.theValueAndTheEntryMust"));
      return;
    }
    setRunning(true);
    try {
      setResult(
        await test({
          environmentId: workspace().environment._id,
          source: props.source,
          name: props.name.trim() || t("validatorsSection.thisValidator"),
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
      <p class="m-0 text-[0.8125rem] text-muted">{t("validatorsSection.runsTheCodeAsItIs")}</p>
      <div class="grid gap-4 md:grid-cols-2">
        <div class="flex flex-col gap-1.5">
          <span class="text-sm font-medium">{t("validatorsSection.valueJson")}</span>
          <div class="h-40 overflow-hidden rounded-lg border border-line bg-surface">
            <CodeEditor
              label={t("validatorsSection.sampleValue")}
              value={value()}
              onChange={setValue}
              extensions={[json()]}
              class="h-full"
            />
          </div>
        </div>
        <div class="flex flex-col gap-1.5">
          <span class="text-sm font-medium">{t("validatorsSection.entryJsonContextEntry")}</span>
          <div class="h-40 overflow-hidden rounded-lg border border-line bg-surface">
            <CodeEditor
              label={t("validatorsSection.sampleEntry")}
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
          label={t("validatorsSection.asAPublish")}
          checked={mode() === "publish"}
          onCheckedChange={(checked) => setMode(checked ? "publish" : "draft")}
        />
        <Button class="ms-auto" disabled={running()} onClick={() => void run()}>
          <Icon name="zap" class="size-4" />
          {t("validatorsSection.runTest")}
        </Button>
      </div>
      <FormError message={error()} />
      <Show when={result()}>
        {(outcome) => (
          <section
            aria-label={t("validatorsSection.testResult")}
            class={`flex flex-col gap-2 rounded-lg border px-4 py-3 ${
              outcome().passed
                ? "border-emerald-200 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10"
                : "border-red-200 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10"
            }`}
          >
            <div class="flex items-center gap-2 text-sm font-medium">
              <Icon name={outcome().passed ? "circleCheck" : "x"} class="size-4" />
              {outcome().passed ? t("validatorsSection.passes") : t("validatorsSection.fails")}
              <span class="ms-auto text-xs font-normal text-muted">
                {t("validatorsSection.ms", { durationMs: outcome().durationMs })}
              </span>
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
              <span class="font-medium">
                {t("validatorsSection.version", { revision: version.revision })}
              </span>
              <Show when={index() === 0}>
                <Badge tone="success">{t("validatorsSection.current")}</Badge>
              </Show>
              <span class="text-xs text-muted">
                <RelativeTime time={version.createdAt} />
              </span>
              <span class="ms-auto flex gap-1.5">
                <Button
                  size="sm"
                  variant="ghost"
                  aria-expanded={open() === version.revision ? "true" : "false"}
                  onClick={() => {
                    setOpen(open() === version.revision ? null : version.revision);
                  }}
                >
                  {open() === version.revision
                    ? t("validatorsSection.hideCode")
                    : t("validatorsSection.showCode")}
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
                        toast(
                          t("validatorsSection.versionRestored", { revision: version.revision }),
                        );
                      } catch (error) {
                        toast(t("validatorsSection.couldntRestoreIt"), {
                          description: toAppError(error).message,
                        });
                      }
                    }}
                  >
                    {t("common.restore")}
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
