import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera-cms/convex-solid";
import type { FieldDef, ModelDef } from "@tessera-cms/core";
import { Avatar, Badge, Button, Icon, IconButton, RelativeTime, Skeleton } from "@tessera-cms/ui";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@ui-sdk/solid/select";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { TaskSheet } from "~/components/collaboration/tasks";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";
import { useWorkspace } from "~/lib/workspace";

const MENTION_AT_END = /(^|\s)@([\w.-]*)$/;
/** Splits text around mentions (the capture keeps them); `IS_MENTION` tells the parts apart. */
const MENTION = /(@[\w.-]{3,64})/;
const IS_MENTION = /^@[\w.-]{3,64}$/;

/** Comment text with @mentions emphasized. */
function Body(props: { text: string }) {
  return (
    <p class="m-0 text-sm leading-relaxed break-words whitespace-pre-wrap">
      <For each={props.text.split(MENTION)}>
        {(part) =>
          IS_MENTION.test(part) ? (
            <strong class="rounded bg-brand-soft px-0.5 font-medium text-brand">{part}</strong>
          ) : (
            part
          )
        }
      </For>
    </p>
  );
}

/** A textarea that suggests project members after `@`. */
function Composer(props: {
  entryId: Id<"entries">;
  placeholder: string;
  submitLabel: string;
  onSubmit: (body: string) => Promise<void>;
  onCancel?: () => void;
}) {
  const members = useQuery(() => convexQuery(api.comments.mentionable, { entryId: props.entryId }));
  const [text, setText] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  // The suggestion Enter or Tab picks; arrow keys move it.
  const [highlight, setHighlight] = createSignal(0);
  const listId = `mentions-${crypto.randomUUID()}`;
  let input: HTMLTextAreaElement | undefined;
  const partial = () => MENTION_AT_END.exec(text())?.[2];
  const suggestions = () => {
    const typed = partial();
    if (typed === undefined) return [];
    return (members.isSuccess ? members.data : [])
      .filter((name) => name.toLowerCase().startsWith(typed.toLowerCase()))
      .slice(0, 5);
  };
  const pick = (name: string) => {
    setText(text().replace(MENTION_AT_END, (_, space: string) => `${space}@${name} `));
    input?.focus();
  };
  const submit = async () => {
    if (!text().trim()) return;
    setBusy(true);
    try {
      await props.onSubmit(text());
      setText("");
    } catch (error) {
      toast(t("commentsPanel.couldntPostTheComment"), { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="flex flex-col rounded-lg border border-line bg-surface shadow-xs transition-[border-color,box-shadow] focus-within:border-[var(--ui-ring-border)] focus-within:ring-3 focus-within:ring-[var(--ui-ring)]">
      <textarea
        ref={(el) => {
          input = el;
        }}
        class="min-h-16 w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-sm outline-none placeholder:text-muted"
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestions().length > 0 ? "true" : "false"}
        aria-controls={listId}
        aria-activedescendant={
          suggestions().length > 0
            ? `${listId}-${Math.min(highlight(), suggestions().length - 1)}`
            : undefined
        }
        value={text()}
        onInput={(event) => {
          setText(event.currentTarget.value);
          setHighlight(0);
        }}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
            void submit();
            return;
          }
          const shown = suggestions();
          if (shown.length === 0) return;
          const active = Math.min(highlight(), shown.length - 1);
          if (event.key === "ArrowDown" || event.key === "ArrowUp") {
            event.preventDefault();
            const step = event.key === "ArrowDown" ? 1 : -1;
            setHighlight((active + step + shown.length) % shown.length);
          } else if ((event.key === "Enter" || event.key === "Tab") && !event.shiftKey) {
            const name = shown[active];
            if (!name) return;
            event.preventDefault();
            pick(name);
          }
        }}
      />
      <Show when={suggestions().length > 0}>
        <div
          id={listId}
          role="listbox"
          aria-label={t("commentsPanel.mentionSuggestions")}
          class="flex flex-wrap gap-1 px-2 pb-1"
        >
          <For each={suggestions()}>
            {(name, index) => (
              <Button
                id={`${listId}-${index()}`}
                role="option"
                aria-selected={
                  index() === Math.min(highlight(), suggestions().length - 1) ? "true" : "false"
                }
                variant="ghost"
                size="sm"
                class="aria-selected:bg-brand-soft aria-selected:text-brand"
                tabindex={-1}
                onClick={() => pick(name)}
              >
                <Avatar name={name} size="xs" />@{name}
              </Button>
            )}
          </For>
        </div>
      </Show>
      <div class="flex items-center justify-end gap-1.5 px-2 pb-2">
        <span class="me-auto ps-1 text-[11px] text-muted">
          {t("commentsPanel.toMentionToPost")}
        </span>
        <Show when={props.onCancel}>
          {(cancel) => (
            <Button variant="ghost" size="sm" onClick={() => cancel()()}>
              {t("common.cancel")}
            </Button>
          )}
        </Show>
        <Button
          variant="outline"
          size="sm"
          disabled={busy() || !text().trim()}
          onClick={() => void submit()}
        >
          <Icon name="send" class="size-3.5" />
          {props.submitLabel}
        </Button>
      </div>
    </div>
  );
}

type Thread = FunctionReturnType<typeof api.comments.list>[number];

const useComments = (entryId: () => Id<"entries">) =>
  useQuery(() => convexQuery(api.comments.list, { entryId: entryId() }));

/** How many open threads the entry has, for a tab label; nothing while there are none. */
export function OpenCommentCount(props: { entryId: Id<"entries"> }) {
  const threads = useComments(() => props.entryId);
  const count = () => threads.data.filter((thread) => thread.resolvedAt === null).length;
  return (
    <Loading fallback={null}>
      <Show when={count() > 0}>
        <span class="rounded-full bg-canvas px-1.5 text-[11px] font-medium text-muted tabular-nums ring-1 ring-line ring-inset">
          {count()}
        </span>
      </Show>
    </Loading>
  );
}

/**
 * An entry's comment threads: post on the whole entry or one field, reply, resolve, and delete
 * your own. `field` narrows the list and the composer to one field.
 */
export function CommentsPanel(props: {
  entryId: Id<"entries">;
  model: ModelDef;
  field: string | null;
  onFieldChange: (field: string | null) => void;
}) {
  const threads = useComments(() => props.entryId);
  const me = useQuery(() => convexQuery(api.instance.me, {}));
  const add = useConvexMutation(api.comments.add);
  const [showResolved, setShowResolved] = createSignal(false);
  const fieldName = (apiId: string) =>
    props.model.fields.find((field) => field.apiId === apiId)?.displayName ?? apiId;
  const visible = () =>
    threads.data.filter((thread) => props.field === null || thread.field === props.field);
  const open = () => visible().filter((thread) => thread.resolvedAt === null);
  const resolved = () => visible().filter((thread) => thread.resolvedAt !== null);
  const targets = () => [
    { value: "", label: t("commentsPanel.theWholeEntry") },
    ...props.model.fields.map((field) => ({ value: field.apiId, label: field.displayName })),
  ];

  return (
    <div class="flex flex-col gap-3">
      <div class="flex items-center gap-2 text-xs text-muted">
        <span aria-hidden="true">{t("common.on")}</span>
        <Select<string>
          value={props.field ?? ""}
          onValueChange={(value) => props.onFieldChange(value ? (value as string) : null)}
          itemToLabel={(value) =>
            targets().find((target) => target.value === value)?.label ?? String(value)
          }
        >
          <SelectTrigger
            aria-label={t("commentsPanel.commentOn")}
            class="h-7 min-w-0 flex-1 text-xs"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <For each={targets()}>
              {(target) => <SelectItem value={target.value}>{target.label}</SelectItem>}
            </For>
          </SelectContent>
        </Select>
      </div>
      <Composer
        entryId={props.entryId}
        placeholder={
          props.field
            ? t("commentsPanel.commentOn2", { field: fieldName(props.field) })
            : t("commentsPanel.commentOnThisEntry")
        }
        submitLabel={t("commentsPanel.comment")}
        onSubmit={async (body) => {
          await add({
            entryId: props.entryId,
            body,
            ...(props.field ? { field: props.field } : {}),
          });
        }}
      />
      <Loading
        fallback={
          <div class="flex flex-col gap-2">
            <Skeleton class="h-16" />
            <Skeleton class="h-16" />
          </div>
        }
      >
        <Show
          when={visible().length > 0}
          fallback={
            <div class="flex flex-col items-center gap-1.5 rounded-lg border border-dashed border-zinc-300 px-4 py-7 text-center dark:border-zinc-700">
              <Icon name="messageSquare" class="size-4 text-muted" />
              <p class="m-0 text-[0.8125rem] font-medium">{t("commentsPanel.noCommentsYet")}</p>
              <p class="m-0 text-xs text-muted">{t("commentsPanel.discussTheEntryOrAField")}</p>
            </div>
          }
        >
          <ul
            class="m-0 flex list-none flex-col gap-2.5 p-0"
            aria-label={t("commentsPanel.commentThreads")}
          >
            <For each={open()} keyed={(thread) => thread._id}>
              {(thread) => (
                <ThreadItem
                  thread={thread()}
                  entryId={props.entryId}
                  myId={me.data.userId}
                  fieldName={fieldName}
                  model={props.model}
                />
              )}
            </For>
          </ul>
          <Show when={resolved().length > 0}>
            <div>
              <Button variant="ghost" size="sm" onClick={() => setShowResolved(!showResolved())}>
                <Icon
                  name="chevronRight"
                  class={`size-3.5 transition-transform ${showResolved() ? "rotate-90" : ""}`}
                />
                {t("commentsPanel.resolved", {
                  value: showResolved() ? t("commentsPanel.hide") : t("common.show"),
                  count: resolved().length,
                })}
              </Button>
            </div>
            <Show when={showResolved()}>
              <ul
                class="m-0 flex list-none flex-col gap-2.5 p-0 opacity-75"
                aria-label={t("commentsPanel.resolvedThreads")}
              >
                <For each={resolved()} keyed={(thread) => thread._id}>
                  {(thread) => (
                    <ThreadItem
                      thread={thread()}
                      entryId={props.entryId}
                      myId={me.data.userId}
                      fieldName={fieldName}
                      model={props.model}
                    />
                  )}
                </For>
              </ul>
            </Show>
          </Show>
        </Show>
      </Loading>
    </div>
  );
}

function ThreadItem(props: {
  thread: Thread;
  entryId: Id<"entries">;
  myId: string;
  fieldName: (apiId: string) => string;
  model: ModelDef;
}) {
  const workspace = useWorkspace();
  const [tasking, setTasking] = createSignal(false);
  const add = useConvexMutation(api.comments.add);
  const resolve = useConvexMutation(api.comments.resolve);
  const remove = useConvexMutation(api.comments.remove);
  const [replying, setReplying] = createSignal(false);
  const report = (title: string) => (error: unknown) =>
    toast(title, { description: toAppError(error).message });
  return (
    <li class="group/thread flex flex-col gap-2.5 rounded-lg border border-line bg-surface p-3 shadow-xs">
      <div class="flex gap-2.5">
        <Avatar name={props.thread.author ?? "?"} size="sm" />
        <div class="flex min-w-0 flex-1 flex-col gap-1">
          <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted">
            <span class="text-[0.8125rem] font-medium text-ink">
              {props.thread.author ?? t("common.someone")}
            </span>
            <RelativeTime time={props.thread.createdAt} />
          </div>
          <Show when={props.thread.field !== null || props.thread.resolvedAt !== null}>
            <div class="flex flex-wrap gap-1">
              <Show when={props.thread.field}>
                {(field) => <Badge tone="info">{props.fieldName(field())}</Badge>}
              </Show>
              <Show when={props.thread.resolvedAt !== null}>
                <Badge tone="success">
                  {t("commentsPanel.resolvedBy", {
                    resolvedBy: props.thread.resolvedBy ?? t("commentsPanel.someone"),
                  })}
                </Badge>
              </Show>
            </div>
          </Show>
          <Body text={props.thread.body} />
        </div>
      </div>
      <Show when={props.thread.replies.length > 0}>
        <ul class="m-0 ms-[0.6875rem] flex list-none flex-col gap-2.5 border-s border-line p-0 ps-[1.1875rem]">
          <For each={props.thread.replies} keyed={(reply) => reply._id}>
            {(reply) => (
              <li class="flex gap-2">
                <Avatar name={reply().author ?? "?"} size="xs" class="mt-px" />
                <div class="flex min-w-0 flex-1 flex-col gap-0.5">
                  <div class="flex items-center gap-2 text-xs text-muted">
                    <span class="font-medium text-ink">
                      {reply().author ?? t("common.someone")}
                    </span>
                    <RelativeTime time={reply().createdAt} />
                  </div>
                  <Body text={reply().body} />
                </div>
              </li>
            )}
          </For>
        </ul>
      </Show>
      <Show
        when={replying()}
        fallback={
          <div class="-mb-1 ms-7 flex items-center gap-0.5">
            <Button variant="ghost" size="sm" onClick={() => setReplying(true)}>
              {t("commentsPanel.reply")}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() =>
                void resolve({
                  commentId: props.thread._id,
                  resolved: props.thread.resolvedAt === null,
                }).catch(report(t("commentsPanel.couldntUpdateTheThread")))
              }
            >
              <Icon name={props.thread.resolvedAt === null ? "circleCheck" : "history"} />
              {props.thread.resolvedAt === null
                ? t("commentsPanel.resolve")
                : t("commentsPanel.reopen")}
            </Button>
            {/* Tasks (components/collaboration): the thread becomes a to-do on the entry. */}
            <Show when={workspace().permissions.includes("content:update")}>
              <Button variant="ghost" size="sm" onClick={() => setTasking(true)}>
                <Icon name="plus" />
                {t("commentsPanel.turnIntoTask")}
              </Button>
              <TaskSheet
                open={tasking()}
                onOpenChange={setTasking}
                entry={{ id: props.entryId, model: props.model }}
                initial={{
                  title: (props.thread.body.split("\n")[0] ?? "").slice(0, 120),
                  description: props.thread.body,
                  field: props.thread.field,
                  commentId: props.thread._id,
                }}
              />
            </Show>
            <Show when={props.thread.authorId === props.myId}>
              <span class="ms-auto opacity-0 transition-opacity group-hover/thread:opacity-100 focus-within:opacity-100">
                <IconButton
                  icon="trash"
                  variant="ghost"
                  size="sm"
                  label={t("commentsPanel.deleteThisThread")}
                  onClick={() =>
                    void remove({ commentId: props.thread._id }).catch(
                      report(t("common.couldntDeleteIt")),
                    )
                  }
                />
              </span>
            </Show>
          </div>
        }
      >
        <Composer
          entryId={props.entryId}
          placeholder={t("commentsPanel.reply2")}
          submitLabel={t("commentsPanel.reply")}
          onCancel={() => setReplying(false)}
          onSubmit={async (body) => {
            await add({ entryId: props.entryId, body, parentId: props.thread._id });
            setReplying(false);
          }}
        />
      </Show>
    </li>
  );
}

/**
 * A field's comments button: the open thread count when there are some (always shown), or an
 * icon shown while the field is hovered or focused (the editor's `group/field`).
 */
export function FieldCommentButton(props: {
  entryId: Id<"entries">;
  field: FieldDef;
  onOpen: (field: string) => void;
}) {
  const threads = useComments(() => props.entryId);
  const count = () =>
    threads.data.filter(
      (thread) => thread.field === props.field.apiId && thread.resolvedAt === null,
    ).length;
  return (
    <Loading fallback={null}>
      <Button
        variant="ghost"
        size="sm"
        data-icon-only={count() > 0 ? undefined : ""}
        class={
          count() > 0
            ? "text-brand"
            : "opacity-0 transition-opacity group-focus-within/field:opacity-100 group-hover/field:opacity-100 focus-visible:opacity-100"
        }
        aria-label={t("commentsPanel.commentsOn", { displayName: props.field.displayName })}
        title={
          count() > 0 ? t("commentsPanel.open", { count: count() }) : t("commentsPanel.comment")
        }
        onClick={() => props.onOpen(props.field.apiId)}
      >
        <Icon name="messageSquare" class="size-3.5" />
        <Show when={count() > 0}>
          <span class="tabular-nums">{count()}</span>
        </Show>
      </Button>
    </Loading>
  );
}
