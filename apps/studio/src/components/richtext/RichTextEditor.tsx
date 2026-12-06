import type { JSX } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import type { FieldDef, ModelDef } from "@tessera/core";
import { Button, TextField } from "@tessera/ui";
import { Editor, type JSONContent } from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { createEffect, createSignal, For, onSettled, Show, untrack } from "solid-js";
import { EntryDrawer } from "~/components/entries/EntryDrawer";
import { EntryPicker } from "~/components/entries/EntryPicker";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { Embed, type SlashItem, type SlashMenuState, slashCommands } from "./extensions";

/** Links keep to web, mail and relative URLs: the same ones the renderers output. */
const SAFE_HREF = /^(https?:\/\/|mailto:|[/#?])/i;

const TOOL_CLASS =
  "inline-flex h-7 min-w-7 items-center justify-center rounded border-0 bg-transparent px-1.5 text-xs font-medium text-slate-700 hover:bg-slate-100 disabled:opacity-40 aria-pressed:bg-indigo-100 aria-pressed:text-indigo-800 dark:text-slate-200 dark:hover:bg-slate-800 dark:aria-pressed:bg-indigo-950 dark:aria-pressed:text-indigo-200";

function ToolButton(props: {
  label: string;
  active?: boolean;
  disabled?: boolean;
  onClick: () => void;
  children: JSX.Element;
}) {
  return (
    <button
      type="button"
      aria-label={props.label}
      title={props.label}
      aria-pressed={props.active === undefined ? undefined : props.active ? "true" : "false"}
      disabled={props.disabled}
      // Keeps the editor's selection while the toolbar is used.
      onMouseDown={(event) => event.preventDefault()}
      onClick={() => props.onClick()}
      class={TOOL_CLASS}
    >
      {props.children}
    </button>
  );
}

const Divider = () => (
  <span aria-hidden="true" class="mx-1 h-5 w-px bg-slate-200 dark:bg-slate-700" />
);

/**
 * Edits a rich text field with Tiptap: headings, marks, links, lists, quotes, code, tables and,
 * when the field allows it, embedded entries. A toolbar and a "/" menu insert blocks; Markdown
 * shortcuts (`## `, `- `, `**bold**`…) work as you type; pasted content keeps only what the
 * document format supports. The value is ProseMirror JSON, or null when the editor is empty.
 * `value` is read once, when the editor starts.
 */
export function RichTextEditor(props: {
  label: string;
  name: string;
  description?: string | undefined;
  error?: string | undefined;
  required: boolean;
  field: FieldDef;
  locale: string;
  value: unknown;
  onValueChange: (value: JSONContent | null) => void;
}) {
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  const [editor, setEditor] = createSignal<Editor>();
  // Bumped on every transaction, so toolbar state re-reads the editor.
  const [revision, setRevision] = createSignal(0);
  const [slash, setSlash] = createSignal<SlashMenuState | null>(null);
  const [picking, setPicking] = createSignal(false);
  const [linkOpen, setLinkOpen] = createSignal(false);
  const [href, setHref] = createSignal("");
  const [linkError, setLinkError] = createSignal<string | null>(null);
  const [editing, setEditing] = createSignal<{ model: ModelDef; entryId: Id<"entries"> }>();
  const [editorOpen, setEditorOpen] = createSignal(false);
  let host: HTMLDivElement | undefined;
  let slashMenu: HTMLDivElement | undefined;

  const ids = {
    label: `${props.name}-label`,
    description: `${props.name}-description`,
    error: `${props.name}-error`,
  };
  const embedModelIds = () => props.field.config?.allowedModelIds ?? [];
  const canEmbed = () => embedModelIds().length > 0;
  const active = (name: string, attrs?: Record<string, unknown>) => {
    revision();
    return editor()?.isActive(name, attrs) ?? false;
  };
  const can = (check: (editor: Editor) => boolean) => {
    revision();
    const current = editor();
    return current ? check(current) : false;
  };
  const run = (command: (editor: Editor) => void) => {
    const current = editor();
    if (current) command(current);
  };

  const summary = async (entryId: string) => {
    const [found] = await queryClient.query(
      convexQuery(api.entries.summaries, {
        environmentId: workspace().environment._id,
        entryIds: [entryId],
        locale: props.locale,
      }),
    );
    return found ?? null;
  };
  const modelOf = (apiId: string) =>
    workspace().snapshot.models.find((model) => model.apiId === apiId);

  const slashItems = (): SlashItem[] => [
    {
      title: "Text",
      description: "A plain paragraph",
      keywords: "paragraph p",
      run: (e, range) => e.chain().focus().deleteRange(range).setParagraph().run(),
    },
    ...([1, 2, 3] as const).map((level) => ({
      title: `Heading ${level}`,
      description: level === 1 ? "Page title" : level === 2 ? "Section" : "Subsection",
      keywords: `h${level} title`,
      run: (e: Editor, range: { from: number; to: number }) =>
        e.chain().focus().deleteRange(range).setHeading({ level }).run(),
    })),
    {
      title: "Bulleted list",
      description: "A list with bullets",
      keywords: "ul unordered",
      run: (e, range) => e.chain().focus().deleteRange(range).toggleBulletList().run(),
    },
    {
      title: "Numbered list",
      description: "A list with numbers",
      keywords: "ol ordered",
      run: (e, range) => e.chain().focus().deleteRange(range).toggleOrderedList().run(),
    },
    {
      title: "Quote",
      description: "A quotation",
      keywords: "blockquote",
      run: (e, range) => e.chain().focus().deleteRange(range).toggleBlockquote().run(),
    },
    {
      title: "Code block",
      description: "Code in a monospace block",
      keywords: "pre snippet",
      run: (e, range) => e.chain().focus().deleteRange(range).toggleCodeBlock().run(),
    },
    {
      title: "Table",
      description: "A 3 × 3 table with a header row",
      keywords: "grid",
      run: (e, range) =>
        e
          .chain()
          .focus()
          .deleteRange(range)
          .insertTable({ rows: 3, cols: 3, withHeaderRow: true })
          .run(),
    },
    {
      title: "Divider",
      description: "A horizontal rule",
      keywords: "hr line separator",
      run: (e, range) => e.chain().focus().deleteRange(range).setHorizontalRule().run(),
    },
    ...(canEmbed()
      ? [
          {
            title: "Embed entry",
            description: "Show another entry in the text",
            keywords: "reference link entry",
            run: (e: Editor, range: { from: number; to: number }) => {
              e.chain().focus().deleteRange(range).run();
              setPicking(true);
            },
          },
        ]
      : []),
  ];

  onSettled(() => {
    if (!host) return;
    const initial = untrack(() => props.value);
    const instance = new Editor({
      element: host,
      extensions: [
        StarterKit.configure({
          heading: { levels: [1, 2, 3, 4] },
          link: { openOnClick: false, autolink: true, defaultProtocol: "https" },
        }),
        TableKit.configure({ table: { resizable: false } }),
        Placeholder.configure({ placeholder: "Write, or type / for blocks…" }),
        Embed.configure({
          describe: async (entryId) => {
            const found = await summary(entryId);
            return found
              ? {
                  title: found.title ?? "Untitled",
                  model: modelOf(found.modelApiId)?.displayName ?? found.modelApiId,
                  stages: found.documentInStages,
                }
              : null;
          },
          open: (entryId) => {
            void summary(entryId).then((found) => {
              const model = found ? modelOf(found.modelApiId) : undefined;
              if (found && model) {
                setEditing({ model, entryId: found.id });
                setEditorOpen(true);
              }
            });
          },
        }),
        slashCommands({ items: slashItems, onChange: setSlash }),
      ],
      content: typeof initial === "object" && initial !== null ? initial : undefined,
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-multiline": "true",
          "aria-labelledby": ids.label,
          "aria-describedby": [ids.description, ids.error].join(" "),
          class: "rich-text min-h-40 px-3 py-2 outline-none",
        },
      },
      onUpdate: ({ editor: current }) =>
        props.onValueChange(current.isEmpty ? null : current.getJSON()),
      onTransaction: () => setRevision(revision() + 1),
    });
    setEditor(instance);
    return () => instance.destroy();
  });

  // The "/" menu lives in the top layer, so sheets and their transforms can't clip or shift it.
  createEffect(slash, (state) => {
    if (!slashMenu) return;
    if (state && !slashMenu.matches(":popover-open")) slashMenu.showPopover();
    if (!state && slashMenu.matches(":popover-open")) slashMenu.hidePopover();
  });

  const openLink = (open: boolean) => {
    if (open) {
      const current = editor()?.getAttributes("link").href;
      setHref(typeof current === "string" ? current : "");
      setLinkError(null);
    }
    setLinkOpen(open);
  };
  const applyLink = () => {
    const value = href().trim();
    if (!SAFE_HREF.test(value)) {
      setLinkError("Use an http(s) or mailto link, or a path starting with /");
      return;
    }
    run((e) => {
      if (e.state.selection.empty && !e.isActive("link")) {
        e.chain()
          .focus()
          .insertContent({
            type: "text",
            text: value,
            marks: [{ type: "link", attrs: { href: value } }],
          })
          .run();
      } else {
        e.chain().focus().extendMarkRange("link").setLink({ href: value }).run();
      }
    });
    setLinkOpen(false);
  };

  return (
    <div class="flex flex-col gap-1.5">
      <span id={ids.label} class="text-sm font-medium">
        {props.label}
        <Show when={props.required}>
          <span class="text-red-600" aria-hidden="true">
            {" "}
            *
          </span>
        </Show>
      </span>
      <div
        class={`overflow-hidden rounded-md border bg-surface focus-within:ring-2 focus-within:ring-indigo-300 ${
          props.error ? "border-red-500" : "border-slate-300 dark:border-slate-600"
        }`}
      >
        <div
          role="toolbar"
          aria-label={`${props.label} formatting`}
          class="flex flex-wrap items-center gap-0.5 border-b border-line bg-slate-50 px-1.5 py-1 dark:bg-slate-900"
        >
          <ToolButton
            label="Paragraph"
            active={active("paragraph")}
            onClick={() => run((e) => e.chain().focus().setParagraph().run())}
          >
            P
          </ToolButton>
          <For each={[1, 2, 3] as const}>
            {(level) => (
              <ToolButton
                label={`Heading ${level}`}
                active={active("heading", { level })}
                onClick={() => run((e) => e.chain().focus().toggleHeading({ level }).run())}
              >
                H{level}
              </ToolButton>
            )}
          </For>
          <Divider />
          <ToolButton
            label="Bold"
            active={active("bold")}
            onClick={() => run((e) => e.chain().focus().toggleBold().run())}
          >
            <strong>B</strong>
          </ToolButton>
          <ToolButton
            label="Italic"
            active={active("italic")}
            onClick={() => run((e) => e.chain().focus().toggleItalic().run())}
          >
            <em>I</em>
          </ToolButton>
          <ToolButton
            label="Underline"
            active={active("underline")}
            onClick={() => run((e) => e.chain().focus().toggleUnderline().run())}
          >
            <u>U</u>
          </ToolButton>
          <ToolButton
            label="Strikethrough"
            active={active("strike")}
            onClick={() => run((e) => e.chain().focus().toggleStrike().run())}
          >
            <s>S</s>
          </ToolButton>
          <ToolButton
            label="Inline code"
            active={active("code")}
            onClick={() => run((e) => e.chain().focus().toggleCode().run())}
          >
            {"</>"}
          </ToolButton>
          <Popover open={linkOpen()} onOpenChange={openLink}>
            <PopoverTrigger
              aria-label="Link"
              title="Link"
              aria-pressed={active("link") ? "true" : "false"}
              onMouseDown={(event) => event.preventDefault()}
              class={TOOL_CLASS}
            >
              Link
            </PopoverTrigger>
            <PopoverContent class="w-80">
              <div class="flex flex-col gap-3">
                <PopoverTitle class="text-sm font-semibold">Link</PopoverTitle>
                <TextField
                  label="URL"
                  type="url"
                  placeholder="https://"
                  value={href()}
                  error={linkError() ?? undefined}
                  onValueChange={setHref}
                />
                <div class="flex justify-end gap-2">
                  <Show when={active("link")}>
                    <Button
                      variant="outline"
                      onClick={() => {
                        run((e) => e.chain().focus().extendMarkRange("link").unsetLink().run());
                        setLinkOpen(false);
                      }}
                    >
                      Remove link
                    </Button>
                  </Show>
                  <Button variant="solid" onClick={applyLink}>
                    Apply
                  </Button>
                </div>
              </div>
            </PopoverContent>
          </Popover>
          <Divider />
          <ToolButton
            label="Bulleted list"
            active={active("bulletList")}
            onClick={() => run((e) => e.chain().focus().toggleBulletList().run())}
          >
            • List
          </ToolButton>
          <ToolButton
            label="Numbered list"
            active={active("orderedList")}
            onClick={() => run((e) => e.chain().focus().toggleOrderedList().run())}
          >
            1. List
          </ToolButton>
          <ToolButton
            label="Quote"
            active={active("blockquote")}
            onClick={() => run((e) => e.chain().focus().toggleBlockquote().run())}
          >
            “ ”
          </ToolButton>
          <ToolButton
            label="Code block"
            active={active("codeBlock")}
            onClick={() => run((e) => e.chain().focus().toggleCodeBlock().run())}
          >
            {"{ }"}
          </ToolButton>
          <ToolButton
            label="Divider"
            onClick={() => run((e) => e.chain().focus().setHorizontalRule().run())}
          >
            ―
          </ToolButton>
          <ToolButton
            label="Table"
            onClick={() =>
              run((e) =>
                e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
              )
            }
          >
            Table
          </ToolButton>
          <Show when={canEmbed()}>
            <ToolButton label="Embed entry" onClick={() => setPicking(true)}>
              Embed
            </ToolButton>
          </Show>
          <Divider />
          <ToolButton
            label="Undo"
            disabled={!can((e) => e.can().undo())}
            onClick={() => run((e) => e.chain().focus().undo().run())}
          >
            ↶
          </ToolButton>
          <ToolButton
            label="Redo"
            disabled={!can((e) => e.can().redo())}
            onClick={() => run((e) => e.chain().focus().redo().run())}
          >
            ↷
          </ToolButton>
        </div>
        <Show when={active("table")}>
          <div
            role="toolbar"
            aria-label="Table"
            class="flex flex-wrap items-center gap-0.5 border-b border-line bg-indigo-50/60 px-1.5 py-1 dark:bg-indigo-950/40"
          >
            <ToolButton
              label="Add row above"
              onClick={() => run((e) => e.chain().focus().addRowBefore().run())}
            >
              + Row above
            </ToolButton>
            <ToolButton
              label="Add row below"
              onClick={() => run((e) => e.chain().focus().addRowAfter().run())}
            >
              + Row below
            </ToolButton>
            <ToolButton
              label="Add column left"
              onClick={() => run((e) => e.chain().focus().addColumnBefore().run())}
            >
              + Column left
            </ToolButton>
            <ToolButton
              label="Add column right"
              onClick={() => run((e) => e.chain().focus().addColumnAfter().run())}
            >
              + Column right
            </ToolButton>
            <ToolButton
              label="Toggle header row"
              onClick={() => run((e) => e.chain().focus().toggleHeaderRow().run())}
            >
              Header row
            </ToolButton>
            <ToolButton
              label="Delete row"
              onClick={() => run((e) => e.chain().focus().deleteRow().run())}
            >
              − Row
            </ToolButton>
            <ToolButton
              label="Delete column"
              onClick={() => run((e) => e.chain().focus().deleteColumn().run())}
            >
              − Column
            </ToolButton>
            <ToolButton
              label="Delete table"
              onClick={() => run((e) => e.chain().focus().deleteTable().run())}
            >
              Delete table
            </ToolButton>
          </div>
        </Show>
        <div
          ref={(element) => {
            host = element;
          }}
        />
      </div>
      <Show when={props.description}>
        <p id={ids.description} class="m-0 text-xs text-muted">
          {props.description}
        </p>
      </Show>
      <Show when={props.error}>
        <p id={ids.error} role="alert" class="m-0 text-xs text-red-600">
          {props.error}
        </p>
      </Show>
      <div
        ref={(element) => {
          slashMenu = element;
        }}
        popover="manual"
        role="listbox"
        aria-label="Insert a block"
        style={{
          top: `${(slash()?.rect?.bottom ?? 0) + 6}px`,
          left: `${slash()?.rect?.left ?? 0}px`,
        }}
        class="fixed m-0 max-h-80 w-64 overflow-y-auto rounded-lg border border-line bg-white p-1 shadow-lg dark:bg-slate-900"
      >
        <For
          each={slash()?.items ?? []}
          fallback={<p class="m-0 px-2 py-1.5 text-sm text-muted">No matching blocks</p>}
        >
          {(item, index) => (
            <div
              role="option"
              tabindex={-1}
              aria-selected={slash()?.index === index() ? "true" : "false"}
              onMouseDown={(event) => {
                event.preventDefault();
                slash()?.choose(item);
              }}
              class="flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-sm aria-selected:bg-indigo-50 dark:aria-selected:bg-indigo-950"
            >
              <span class="font-medium">{item.title}</span>
              <span class="text-xs text-muted">{item.description}</span>
            </div>
          )}
        </For>
      </div>
      <Show when={canEmbed()}>
        <EntryPicker
          open={picking()}
          onOpenChange={setPicking}
          title="Embed an entry"
          modelIds={embedModelIds()}
          locale={props.locale}
          multiple={false}
          excludeIds={[]}
          onPick={([entryId]) => {
            if (entryId) {
              run((e) =>
                e.chain().focus().insertContent({ type: "embed", attrs: { entryId } }).run(),
              );
            }
          }}
        />
      </Show>
      <Show when={editing()}>
        {(target) => (
          <EntryDrawer
            open={editorOpen()}
            onOpenChange={setEditorOpen}
            model={target().model}
            entryId={target().entryId}
            locale={props.locale}
            onCreated={() => undefined}
            onDeleted={() => undefined}
          />
        )}
      </Show>
    </div>
  );
}
