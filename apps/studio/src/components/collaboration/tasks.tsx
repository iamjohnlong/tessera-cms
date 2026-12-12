import { useQuery } from "@tanstack/solid-query";
import { Link } from "@tanstack/solid-router";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import type { ModelDef } from "@tessera-cms/core";
import {
  Avatar,
  Badge,
  Button,
  Card,
  CheckboxControl,
  DateField,
  EmptyState,
  Icon,
  ListSkeleton,
  MultiSelectField,
  SelectField,
  Skeleton,
  TextAreaField,
  TextField,
} from "@tessera-cms/ui";
import {
  AlertDialog,
  AlertDialogBackdrop,
  AlertDialogClose,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  createConfirm,
} from "@ui-sdk/solid/alert-dialog";
import {
  Menu,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuSeparator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createEffect, createSignal, For, Loading, Show } from "solid-js";
import { Sheet } from "~/components/environments/Sheet";
import { dateFormatter, t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

/**
 * Tasks (COL-04, docs/COLLABORATION.md): the create/edit sheet, a task row with inline
 * complete, the entry sidebar's Tasks card and the dashboard's My tasks.
 */

export type Task = FunctionReturnType<typeof api.tasks.list>[number];

const DAY_MS = 24 * 60 * 60 * 1000;
const shortDate = () => dateFormatter({ month: "short", day: "numeric" });

/** "Due today", "Due tomorrow", "Overdue by 3 days", "Due Dec 14", and how urgent it reads. */
export function dueLabel(
  dueAt: number,
  now = Date.now(),
): { text: string; tone: "danger" | "warning" | "neutral" } {
  const startOf = (time: number) => {
    const date = new Date(time);
    return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  };
  const days = Math.round((startOf(dueAt) - startOf(now)) / DAY_MS);
  if (dueAt < now) {
    return {
      text:
        days >= 0
          ? t("collaborationTasks.overdue")
          : t("collaborationTasks.overdueBy", {
              value: -days,
              value2: days === -1 ? "day" : "days",
            }),
      tone: "danger",
    };
  }
  if (days === 0) return { text: t("collaborationTasks.dueToday"), tone: "warning" };
  if (days === 1) return { text: t("collaborationTasks.dueTomorrow"), tone: "warning" };
  return {
    text: t("collaborationTasks.due", { shortDate: shortDate().format(dueAt) }),
    tone: "neutral",
  };
}

/**
 * Creates or edits a task. On an entry it can name one of its fields and a locale. `initial`
 * pre-fills a new task (a comment turned into a task).
 */
export function TaskSheet(props: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  entry?: { id: Id<"entries">; model: ModelDef };
  task?: Task;
  initial?: {
    title: string;
    description: string;
    field: string | null;
    commentId?: Id<"comments">;
  };
  onSaved?: () => void;
}) {
  const workspace = useWorkspace();
  const create = useConvexMutation(api.tasks.create);
  const update = useConvexMutation(api.tasks.update);
  const members = useQuery(() =>
    convexQuery(api.tasks.assignable, { environmentId: workspace().environment._id }),
  );
  const [title, setTitle] = createSignal("");
  const [description, setDescription] = createSignal("");
  const [assignees, setAssignees] = createSignal<string[]>([]);
  const [due, setDue] = createSignal<string | null>(null);
  const [field, setField] = createSignal<string | null>(null);
  const [locale, setLocale] = createSignal<string | null>(null);
  const [errors, setErrors] = createSignal<Record<string, string>>({});
  const [busy, setBusy] = createSignal(false);

  // Each time the sheet opens it starts from the task (or the pre-filled values).
  createEffect(
    () => props.open,
    (open) => {
      if (!open) return;
      const task = props.task;
      setTitle(task?.title ?? props.initial?.title ?? "");
      setDescription(task?.description ?? props.initial?.description ?? "");
      setAssignees(task ? task.assignees.map((person) => person.id) : []);
      // The due date's local day, as the date field's `YYYY-MM-DD`.
      const due = task?.dueAt == null ? null : new Date(task.dueAt);
      setDue(
        due
          ? `${due.getFullYear()}-${String(due.getMonth() + 1).padStart(2, "0")}-${String(due.getDate()).padStart(2, "0")}`
          : null,
      );
      setField(task?.field ?? props.initial?.field ?? null);
      setLocale(task?.locale ?? null);
      setErrors({});
    },
  );

  const submit = async () => {
    setBusy(true);
    setErrors({});
    // A due date means the end of that day, here.
    const [year, month, day] = (due() ?? "").split("-").map(Number);
    const dueAt =
      year && month && day ? new Date(year, month - 1, day, 23, 59, 59, 999).getTime() : null;
    try {
      if (props.task) {
        await update({
          taskId: props.task._id,
          title: title(),
          description: description(),
          assigneeIds: assignees(),
          dueAt,
        });
        toast(t("collaborationTasks.taskSaved"), { description: title() });
      } else {
        await create({
          environmentId: workspace().environment._id,
          title: title(),
          description: description(),
          assigneeIds: assignees(),
          ...(dueAt === null ? {} : { dueAt }),
          ...(props.entry ? { entryId: props.entry.id } : {}),
          ...(props.entry && field() ? { field: field() ?? undefined } : {}),
          ...(props.entry && locale() ? { locale: locale() ?? undefined } : {}),
          ...(props.initial?.commentId ? { commentId: props.initial.commentId } : {}),
        });
        toast(t("collaborationTasks.taskCreated"), { description: title() });
      }
      props.onOpenChange(false);
      props.onSaved?.();
    } catch (error) {
      const appError = toAppError(error);
      const details = appError.details;
      const key =
        typeof details === "object" && details !== null && "field" in details
          ? String(details.field)
          : null;
      if (key) setErrors({ [key]: appError.message });
      else toast(t("collaborationTasks.couldntSaveTheTask"), { description: appError.message });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Sheet
      title={props.task ? t("collaborationTasks.editTask") : t("collaborationTasks.newTask")}
      description={
        props.entry
          ? t("collaborationTasks.aToDoOnThisEntry")
          : t("collaborationTasks.aToDoForYourTeam")
      }
      open={props.open}
      onOpenChange={props.onOpenChange}
      onSubmit={() => void submit()}
      submitLabel={
        props.task ? t("collaborationTasks.saveTask") : t("collaborationTasks.createTask")
      }
      submitting={busy()}
      submitDisabled={!title().trim()}
    >
      <TextField
        label={t("common.title")}
        name="title"
        value={title()}
        onValueChange={setTitle}
        placeholder={t("collaborationTasks.whatNeedsDoing")}
        error={errors().title}
        required
      />
      <TextAreaField
        label={t("common.description")}
        name="description"
        description={t("collaborationTasks.optionalUsernameMentionsNotifyThatMember")}
        value={description()}
        onValueChange={setDescription}
        rows={4}
        error={errors().description}
      />
      <Loading fallback={<Skeleton class="h-14" />}>
        <MultiSelectField
          label={t("collaborationTasks.assignees")}
          name="assigneeIds"
          placeholder={t("collaborationTasks.nobodyYet")}
          options={members.data.map((person) => ({ value: person.id, label: person.name }))}
          value={assignees()}
          onValueChange={setAssignees}
          error={errors().assigneeIds}
        />
      </Loading>
      <DateField
        label={t("collaborationTasks.dueDate")}
        name="dueAt"
        value={due()}
        onValueChange={setDue}
      />
      <Show when={!props.task && props.entry}>
        {(entry) => (
          <div class="grid gap-4 sm:grid-cols-2">
            <SelectField
              label={t("collaborationTasks.about")}
              name="field"
              options={[
                { value: "", label: t("collaborationTasks.theWholeEntry") },
                ...entry().model.fields.map((f) => ({ value: f.apiId, label: f.displayName })),
              ]}
              value={field() ?? ""}
              onValueChange={(value) => setField(value || null)}
            />
            <Show when={workspace().environment.locales.length > 1}>
              <SelectField
                label={t("common.locale")}
                name="locale"
                options={[
                  { value: "", label: t("collaborationTasks.anyLocale") },
                  ...workspace().environment.locales.map((l) => ({
                    value: l.code,
                    label: l.displayName,
                  })),
                ]}
                value={locale() ?? ""}
                onValueChange={(value) => setLocale(value || null)}
              />
            </Show>
          </div>
        )}
      </Show>
    </Sheet>
  );
}

/** Up to three assignees' avatars, then "+N". */
function Assignees(props: { people: Task["assignees"] }) {
  return (
    <Show when={props.people.length > 0}>
      <span
        class="flex shrink-0 items-center -space-x-1.5"
        title={props.people.map((person) => person.name).join(", ")}
      >
        <For each={props.people.slice(0, 3)}>
          {(person) => <Avatar name={person.name} size="xs" class="ring-2 ring-surface" />}
        </For>
        <Show when={props.people.length > 3}>
          <span class="ps-2.5 text-[11px] text-muted">+{props.people.length - 3}</span>
        </Show>
      </span>
    </Show>
  );
}

/**
 * One task: a checkbox to complete it (for its assignees and creator), its title, what it's on,
 * when it's due and who has it, with Edit and Delete in a ⋯ menu for those who may.
 */
export function TaskRow(props: { task: Task; showEntry?: boolean; model?: ModelDef }) {
  const workspace = useWorkspace();
  const setDone = useConvexMutation(api.tasks.setDone);
  const remove = useConvexMutation(api.tasks.remove);
  const confirmDelete = createConfirm();
  const [editing, setEditing] = createSignal(false);
  const canEdit = () => workspace().permissions.includes("content:update");
  const done = () => props.task.status === "done";
  const due = () => (props.task.dueAt === null ? null : dueLabel(props.task.dueAt));
  const fieldName = () => {
    const apiId = props.task.field;
    if (!apiId) return null;
    const model =
      props.model ??
      workspace().snapshot.models.find((m) => m.apiId === props.task.entry?.modelApiId);
    return model?.fields.find((f) => f.apiId === apiId)?.displayName ?? apiId;
  };
  const report = (title: string) => (error: unknown) =>
    toast(title, { description: toAppError(error).message });

  return (
    <li class="group/row flex items-start gap-3 px-5 py-3 transition-colors hover:bg-canvas/70">
      <span class="pt-0.5">
        <CheckboxControl
          label={
            done()
              ? t("collaborationTasks.reopen", { title: props.task.title })
              : t("collaborationTasks.complete", { title: props.task.title })
          }
          checked={done()}
          disabled={!props.task.canComplete}
          onCheckedChange={(checked) =>
            void setDone({ taskId: props.task._id, done: checked }).catch(
              report(t("collaborationTasks.couldntUpdateTheTask")),
            )
          }
        />
      </span>
      <div class="flex min-w-0 flex-1 flex-col gap-1">
        <p
          class={`m-0 text-sm leading-snug font-medium ${done() ? "text-muted line-through decoration-zinc-400" : ""}`}
        >
          {props.task.title}
        </p>
        <Show when={props.task.description}>
          <p class="m-0 line-clamp-2 text-xs whitespace-pre-line text-muted">
            {props.task.description}
          </p>
        </Show>
        <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
          <Show when={props.showEntry && props.task.entry}>
            {(entry) => (
              <Link
                to="/projects/$slug/content/$modelApiId/$entryId"
                params={{
                  slug: workspace().project.slug,
                  modelApiId: entry().modelApiId,
                  entryId: entry().id,
                }}
                search={{ env: workspace().environment.apiId }}
                class="inline-flex min-w-0 items-center gap-1 rounded-sm hover:text-ink"
              >
                <Icon name="fileText" class="size-3 shrink-0" />
                <span class={`truncate ${entry().title ? "" : "italic"}`}>
                  {entry().title ?? t("common.untitled")}
                </span>
                <span class="shrink-0">· {entry().modelName}</span>
              </Link>
            )}
          </Show>
          <Show when={fieldName()}>{(name) => <Badge tone="info">{name()}</Badge>}</Show>
          <Show when={props.task.locale}>{(code) => <Badge>{code()}</Badge>}</Show>
          <Show
            when={done()}
            fallback={
              <Show when={due()}>
                {(label) => <Badge tone={label().tone}>{label().text}</Badge>}
              </Show>
            }
          >
            <span>
              {t("collaborationTasks.doneBy", {
                name: props.task.completedBy?.name ?? t("collaborationTasks.someone"),
              })}
            </span>
          </Show>
          <Show when={!props.showEntry || !props.task.entry}>
            <span>{t("collaborationTasks.from", { name: props.task.createdBy.name })}</span>
          </Show>
        </div>
      </div>
      <Assignees people={props.task.assignees} />
      <Show when={canEdit()}>
        <Menu>
          <MenuTrigger
            data-variant="ghost"
            data-icon-only=""
            data-size="sm"
            aria-label={t("collaborationTasks.optionsFor", { title: props.task.title })}
            title={t("common.options")}
            class="pointer-fine:opacity-0 pointer-fine:group-hover/row:opacity-100 pointer-fine:focus-visible:opacity-100 pointer-fine:aria-expanded:opacity-100"
          >
            <Icon name="ellipsis" />
          </MenuTrigger>
          <MenuContent align="end" class="min-w-40">
            <MenuItem onSelect={() => setEditing(true)}>
              <MenuItemIcon>
                <Icon name="pencil" />
              </MenuItemIcon>
              {t("collaborationTasks.edit")}
            </MenuItem>
            <MenuSeparator />
            <MenuItem
              class="text-red-600 dark:text-red-400"
              data-agent-confirm={t("collaborationTasks.deletesThisTask")}
              onSelect={async () => {
                if (!(await confirmDelete())) return;
                await remove({ taskId: props.task._id }).then(
                  () =>
                    toast(t("collaborationTasks.taskDeleted"), { description: props.task.title }),
                  report(t("collaborationTasks.couldntDeleteTheTask")),
                );
              }}
            >
              <MenuItemIcon>
                <Icon name="trash" />
              </MenuItemIcon>
              {t("common.delete")}
            </MenuItem>
          </MenuContent>
        </Menu>
        <TaskSheet open={editing()} onOpenChange={setEditing} task={props.task} />
        <AlertDialog controller={confirmDelete.controller}>
          <AlertDialogBackdrop />
          <AlertDialogContent>
            <div class="flex flex-col gap-4">
              <AlertDialogTitle class="text-lg font-semibold">
                {t("collaborationTasks.deleteThisTask")}
              </AlertDialogTitle>
              <AlertDialogDescription class="text-sm text-muted">
                {t("collaborationTasks.andItsNotificationsAreRemovedFor", {
                  title: props.task.title,
                })}
              </AlertDialogDescription>
              <div class="flex justify-end gap-2">
                <AlertDialogClose>{t("common.cancel")}</AlertDialogClose>
                <AlertDialogClose data-variant="destructive" value="confirm">
                  {t("collaborationTasks.deleteTask")}
                </AlertDialogClose>
              </div>
            </div>
          </AlertDialogContent>
        </AlertDialog>
      </Show>
    </li>
  );
}

/** The entry sidebar's Tasks card: the entry's tasks, open ones first, and "Add task". */
export function EntryTasksCard(props: { entryId: Id<"entries">; model: ModelDef }) {
  const workspace = useWorkspace();
  const tasks = useQuery(() => convexQuery(api.tasks.forEntry, { entryId: props.entryId }));
  const [adding, setAdding] = createSignal(false);
  const [showDone, setShowDone] = createSignal(false);
  const open = () => tasks.data.filter((task) => task.status === "open");
  const finished = () => tasks.data.filter((task) => task.status === "done");
  return (
    <Card
      title={t("common.tasks")}
      flush
      actions={
        <Show when={workspace().permissions.includes("content:update")}>
          <Button size="sm" variant="ghost" onClick={() => setAdding(true)}>
            <Icon name="plus" class="size-3.5" />
            {t("collaborationTasks.addTask")}
          </Button>
          <TaskSheet
            open={adding()}
            onOpenChange={setAdding}
            entry={{ id: props.entryId, model: props.model }}
          />
        </Show>
      }
    >
      <Loading
        fallback={
          <div class="flex flex-col px-5 py-4" aria-hidden="true">
            <Skeleton class="my-px h-3.5 w-4/5" />
            <Skeleton class="my-px h-3.5 w-1/2" />
          </div>
        }
      >
        <Show
          when={tasks.data.length > 0}
          fallback={
            <p class="m-0 px-5 py-4 text-xs text-muted">
              {t("collaborationTasks.noTasksYetAddOneTo")}
            </p>
          }
        >
          <ul
            class="m-0 list-none divide-y divide-line p-0"
            aria-label={t("collaborationTasks.entryTasks")}
          >
            <For each={open()} keyed={(task) => task._id}>
              {(task) => <TaskRow task={task()} model={props.model} />}
            </For>
            <Show when={showDone()}>
              <For each={finished()} keyed={(task) => task._id}>
                {(task) => <TaskRow task={task()} model={props.model} />}
              </For>
            </Show>
          </ul>
          <Show when={finished().length > 0}>
            <div class="border-t border-line px-3 py-1.5">
              <Button variant="ghost" size="sm" onClick={() => setShowDone(!showDone())}>
                <Icon
                  name="chevronRight"
                  class={`size-3.5 transition-transform ${showDone() ? "rotate-90" : ""}`}
                />
                {t("collaborationTasks.done", {
                  value: showDone() ? t("collaborationTasks.hide") : t("common.show"),
                  count: finished().length,
                })}
              </Button>
            </div>
          </Show>
        </Show>
      </Loading>
    </Card>
  );
}

/** The dashboard's "My tasks": open tasks assigned to the person, soonest due first. */
export function MyTasksCard() {
  const workspace = useWorkspace();
  const tasks = useQuery(() =>
    convexQuery(api.tasks.list, { environmentId: workspace().environment._id, view: "mine" }),
  );
  return (
    <Card
      title={t("common.myTasks")}
      description={t("collaborationTasks.openTasksAssignedToYouSoonest")}
      flush
      actions={
        <Link
          to="/projects/$slug/tasks"
          params={{ slug: workspace().project.slug }}
          search={{ env: workspace().environment.apiId }}
          class="inline-flex items-center gap-1 text-[0.8125rem] font-medium text-muted transition-colors hover:text-ink"
        >
          {t("collaborationTasks.allTasks")}
          <Icon name="arrowRight" class="size-3.5" />
        </Link>
      }
    >
      <Loading fallback={<ListSkeleton rows={3} leading="avatar" />}>
        <ul class="m-0 list-none divide-y divide-line p-0" aria-label={t("common.myTasks")}>
          <For
            each={tasks.data.slice(0, 6)}
            keyed={(task) => task._id}
            fallback={
              <li>
                <EmptyState
                  icon="circleCheck"
                  title={t("collaborationTasks.nothingOnYourPlate")}
                  description={t("collaborationTasks.tasksAssignedToYouOnEntries")}
                />
              </li>
            }
          >
            {(task) => <TaskRow task={task()} showEntry />}
          </For>
        </ul>
        <Show when={tasks.data.length > 6}>
          <p class="m-0 border-t border-line px-5 py-2.5 text-xs text-muted">
            {t("collaborationTasks.andMoreOnTheTasksPage", { value: tasks.data.length - 6 })}
          </p>
        </Show>
      </Loading>
    </Card>
  );
}
