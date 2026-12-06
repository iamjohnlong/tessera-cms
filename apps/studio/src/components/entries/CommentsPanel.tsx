import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvexMutation } from "@tessera/convex-solid";
import type { FieldDef, ModelDef } from "@tessera/core";
import { Badge, Button, SelectField } from "@tessera/ui";
import { toast } from "@ui-sdk/solid/toast";
import type { FunctionReturnType } from "convex/server";
import { createSignal, For, Loading, Show } from "solid-js";
import { Spinner } from "~/components/Spinner";
import { api, type Id } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

const MENTION_AT_END = /(^|\s)@([\w.-]*)$/;
/** Splits text around mentions (the capture keeps them); `IS_MENTION` tells the parts apart. */
const MENTION = /(@[\w.-]{3,64})/;
const IS_MENTION = /^@[\w.-]{3,64}$/;

const when = (at: number) =>
  new Date(at).toLocaleString([], { dateStyle: "short", timeStyle: "short" });

/** Comment text with @mentions emphasized. */
function Body(props: { text: string }) {
  return (
    <p class="text-sm whitespace-pre-wrap break-words">
      <For each={props.text.split(MENTION)}>
        {(part) =>
          IS_MENTION.test(part) ? <strong class="font-medium text-brand">{part}</strong> : part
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
}) {
  const members = useQuery(() => convexQuery(api.comments.mentionable, { entryId: props.entryId }));
  const [text, setText] = createSignal("");
  const [busy, setBusy] = createSignal(false);
  let input: HTMLTextAreaElement | undefined;
  const partial = () => MENTION_AT_END.exec(text())?.[2];
  const suggestions = () => {
    const typed = partial();
    if (typed === undefined) return [];
    return members.data
      .filter((name) => name.toLowerCase().startsWith(typed.toLowerCase()))
      .slice(0, 5);
  };
  const submit = async () => {
    if (!text().trim()) return;
    setBusy(true);
    try {
      await props.onSubmit(text());
      setText("");
    } catch (error) {
      toast("Couldn't post the comment", { description: toAppError(error).message });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="flex flex-col gap-2">
      <textarea
        ref={(el) => {
          input = el;
        }}
        class="min-h-16 w-full rounded-md border border-line bg-transparent p-2 text-sm"
        placeholder={props.placeholder}
        aria-label={props.placeholder}
        value={text()}
        onInput={(event) => setText(event.currentTarget.value)}
        onKeyDown={(event) => {
          if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) void submit();
        }}
      />
      <Loading fallback={null}>
        <Show when={suggestions().length > 0}>
          <div class="flex flex-wrap gap-1">
            <For each={suggestions()}>
              {(name) => (
                <Button
                  variant="outline"
                  onClick={() => {
                    setText(
                      text().replace(MENTION_AT_END, (_, space: string) => `${space}@${name} `),
                    );
                    input?.focus();
                  }}
                >
                  @{name}
                </Button>
              )}
            </For>
          </div>
        </Show>
      </Loading>
      <div class="flex items-center justify-end gap-2">
        <span class="mr-auto text-xs text-muted">@ mentions a member · ⌘↵ posts</span>
        <Button variant="solid" disabled={busy() || !text().trim()} onClick={() => void submit()}>
          {props.submitLabel}
        </Button>
      </div>
    </div>
  );
}

type Thread = FunctionReturnType<typeof api.comments.list>[number];

const useComments = (entryId: () => Id<"entries">) =>
  useQuery(() => convexQuery(api.comments.list, { entryId: entryId() }));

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

  return (
    <div class="flex flex-col gap-4">
      <SelectField
        label="Comment on"
        options={[
          { value: "", label: "The whole entry" },
          ...props.model.fields.map((field) => ({ value: field.apiId, label: field.displayName })),
        ]}
        value={props.field ?? ""}
        onValueChange={(value) => props.onFieldChange(value ? value : null)}
      />
      <Composer
        entryId={props.entryId}
        placeholder={
          props.field ? `Comment on ${fieldName(props.field)}…` : "Comment on this entry…"
        }
        submitLabel="Comment"
        onSubmit={async (body) => {
          await add({
            entryId: props.entryId,
            body,
            ...(props.field ? { field: props.field } : {}),
          });
        }}
      />
      <Loading fallback={<Spinner />}>
        <Show
          when={visible().length > 0}
          fallback={<p class="text-xs text-muted">No comments yet.</p>}
        >
          <ul class="flex flex-col gap-3" aria-label="Comment threads">
            <For each={open()} keyed={(thread) => thread._id}>
              {(thread) => (
                <ThreadItem
                  thread={thread()}
                  entryId={props.entryId}
                  myId={me.data.userId}
                  fieldName={fieldName}
                />
              )}
            </For>
          </ul>
          <Show when={resolved().length > 0}>
            <Button variant="outline" onClick={() => setShowResolved(!showResolved())}>
              {showResolved() ? "Hide" : "Show"} {resolved().length} resolved
            </Button>
            <Show when={showResolved()}>
              <ul class="flex flex-col gap-3 opacity-75" aria-label="Resolved threads">
                <For each={resolved()} keyed={(thread) => thread._id}>
                  {(thread) => (
                    <ThreadItem
                      thread={thread()}
                      entryId={props.entryId}
                      myId={me.data.userId}
                      fieldName={fieldName}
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
}) {
  const add = useConvexMutation(api.comments.add);
  const resolve = useConvexMutation(api.comments.resolve);
  const remove = useConvexMutation(api.comments.remove);
  const [replying, setReplying] = createSignal(false);
  const report = (title: string) => (error: unknown) =>
    toast(title, { description: toAppError(error).message });
  return (
    <li class="flex flex-col gap-2 rounded-lg border border-line p-3">
      <div class="flex flex-wrap items-center gap-2 text-xs text-muted">
        <span class="font-medium text-fg">{props.thread.author ?? "Someone"}</span>
        <span>{when(props.thread.createdAt)}</span>
        <Show when={props.thread.field}>
          {(field) => <Badge tone="info">{props.fieldName(field())}</Badge>}
        </Show>
        <Show when={props.thread.resolvedAt !== null}>
          <Badge tone="success">resolved by {props.thread.resolvedBy ?? "someone"}</Badge>
        </Show>
      </div>
      <Body text={props.thread.body} />
      <For each={props.thread.replies} keyed={(reply) => reply._id}>
        {(reply) => (
          <div class="ml-3 flex flex-col gap-1 border-l-2 border-line pl-3">
            <div class="flex gap-2 text-xs text-muted">
              <span class="font-medium text-fg">{reply().author ?? "Someone"}</span>
              <span>{when(reply().createdAt)}</span>
            </div>
            <Body text={reply().body} />
          </div>
        )}
      </For>
      <div class="flex flex-wrap gap-2">
        <Button variant="outline" onClick={() => setReplying(!replying())}>
          Reply
        </Button>
        <Button
          variant="outline"
          onClick={() =>
            void resolve({
              commentId: props.thread._id,
              resolved: props.thread.resolvedAt === null,
            }).catch(report("Couldn't update the thread"))
          }
        >
          {props.thread.resolvedAt === null ? "Resolve" : "Reopen"}
        </Button>
        <Show when={props.thread.authorId === props.myId}>
          <Button
            variant="outline"
            aria-label="Delete this thread"
            onClick={() =>
              void remove({ commentId: props.thread._id }).catch(report("Couldn't delete it"))
            }
          >
            Delete
          </Button>
        </Show>
      </div>
      <Show when={replying()}>
        <Composer
          entryId={props.entryId}
          placeholder="Reply…"
          submitLabel="Reply"
          onSubmit={async (body) => {
            await add({ entryId: props.entryId, body, parentId: props.thread._id });
            setReplying(false);
          }}
        />
      </Show>
    </li>
  );
}

/** A field's open comment count, which opens its comments. */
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
      <button
        type="button"
        class="text-xs text-muted hover:text-fg hover:underline"
        aria-label={`Comments on ${props.field.displayName}`}
        onClick={() => props.onOpen(props.field.apiId)}
      >
        {count() > 0 ? `${count()} comment${count() === 1 ? "" : "s"}` : "Comment"}
      </button>
    </Loading>
  );
}
