import type { JSX } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import { convexQuery } from "@tessera/convex-solid";
import { type FieldDef, isDeepEqual, isSafeLinkHref, type ModelDef } from "@tessera/core";
import { Button, Icon, TextField } from "@tessera/ui";
import { type AnyExtension, Editor, type JSONContent } from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import StarterKit from "@tiptap/starter-kit";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import { createEffect, createSignal, For, onSettled, Show, untrack, useContext } from "solid-js";
import { useEntryBrand } from "~/components/brand/EntryBrand";
import { LockedFields } from "~/components/entries/contentAccess";
import { EntryDrawer } from "~/components/entries/EntryDrawer";
import { EntryPicker } from "~/components/entries/EntryPicker";
import { FieldFooter, FieldHeading, FieldName } from "~/components/entries/FieldInput";
import { CoEditingContext } from "~/components/entries/liveEditing";
import { api, type Id } from "~/lib/convex";
import { useWorkspace } from "~/lib/workspace";
import { BrandLint, refreshBrandLint } from "./brandLint";
import { Embed, type SlashItem, type SlashMenuState, slashCommands } from "./extensions";
import { RichTextSync } from "./RichTextSync";

const TOOL_CLASS =
  "inline-flex h-7 min-w-7 shrink-0 items-center justify-center rounded-md border-0 bg-transparent px-1.5 text-xs font-medium whitespace-nowrap text-muted transition-colors hover:bg-canvas hover:text-ink disabled:pointer-events-none disabled:opacity-35 aria-pressed:bg-brand-soft aria-pressed:text-brand";

/** Toolbar icons the shared icon set doesn't have (Lucide's paths). */
const TOOL_ICONS = {
  paragraph: ["M13 4v16", "M17 4v16", "M19 4H9.5a4.5 4.5 0 0 0 0 9H13"],
  heading1: ["M4 12h8", "M4 18V6", "M12 18V6", "m17 12 3-2v8"],
  heading2: ["M4 12h8", "M4 18V6", "M12 18V6", "M21 18h-4c0-4 4-3 4-6 0-1.5-2-2.5-4-1"],
  heading3: [
    "M4 12h8",
    "M4 18V6",
    "M12 18V6",
    "M17.5 10.5c1.7-1 3.5 0 3.5 1.5a2 2 0 0 1-2 2",
    "M17 17.5c2 1.5 4 .3 4-1.5a2 2 0 0 0-2-2",
  ],
  bold: ["M6 12h9a4 4 0 0 1 0 8H7a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h7a4 4 0 0 1 0 8"],
  italic: ["M19 4h-9", "M14 20H5", "M15 4 9 20"],
  underline: ["M6 4v6a6 6 0 0 0 12 0V4", "M4 20h16"],
  strike: ["M16 4H9a3 3 0 0 0-2.83 4", "M14 12a4 4 0 0 1 0 8H6", "M4 12h16"],
  code: ["m16 18 6-6-6-6", "m8 6-6 6 6 6"],
  bulletList: ["M3 12h.01", "M3 18h.01", "M3 6h.01", "M8 12h13", "M8 18h13", "M8 6h13"],
  orderedList: [
    "M10 12h11",
    "M10 18h11",
    "M10 6h11",
    "M4 10h2",
    "M4 6h1v4",
    "M6 18H4c0-1 2-2 2-3s-1-1.5-2-1",
  ],
  quote: ["M17 6H3", "M21 12H8", "M21 18H8", "M3 12v6"],
  codeBlock: [
    "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
    "m10 9-3 3 3 3",
    "m14 15 3-3-3-3",
  ],
  divider: ["M5 12h14"],
  table: [
    "M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z",
    "M3 9h18",
    "M3 15h18",
    "M12 3v18",
  ],
  undo: ["M9 14 4 9l5-5", "M4 9h10.5a5.5 5.5 0 0 1 0 11H11"],
  redo: ["m15 14 5-5-5-5", "M20 9H9.5a5.5 5.5 0 0 0 0 11H13"],
} satisfies Record<string, string[]>;

function ToolIcon(props: { name: keyof typeof TOOL_ICONS }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="2"
      stroke-linecap="round"
      stroke-linejoin="round"
      class="size-4"
      aria-hidden="true"
    >
      <For each={TOOL_ICONS[props.name]}>{(path) => <path d={path} />}</For>
    </svg>
  );
}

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

/**
 * A run of related tools. The toolbar wraps between groups; each group after the first draws a
 * divider in the gap on its left, which the toolbar clips when the group starts a new row.
 */
const TOOL_GROUP =
  "relative flex items-center gap-0.5 not-first:before:absolute not-first:before:top-1.5 not-first:before:bottom-1.5 not-first:before:-left-[4.5px] not-first:before:w-px not-first:before:bg-line";

/**
 * Edits a rich text field with Tiptap: headings, marks, links, lists, quotes, code, tables and,
 * when the field allows it, embedded entries. A toolbar and a "/" menu insert blocks; Markdown
 * shortcuts (`## `, `- `, `**bold**`…) work as you type; pasted content keeps only what the
 * document format supports. The value is ProseMirror JSON, or null when the editor is empty.
 * `value` is read when the editor starts, and again when it's replaced from outside (copied
 * from another locale or translated). `dir` sets the text direction of the content only.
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
  /** The field's actions, beside its label. */
  addon?: JSX.Element;
  /** "rtl" for right-to-left locales; the toolbar stays left-to-right. */
  dir?: "rtl" | undefined;
  /** The value shown is the fallback locale's: this locale has none of its own. */
  inherited?: boolean;
}) {
  const workspace = useWorkspace();
  const queryClient = useQueryClient();
  // Brand kit lint markers, inside the entry editor (components/brand).
  const brand = useEntryBrand();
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

  // Co-editing (docs/COLLABORATION.md): a saved entry's top-level rich text field, for someone
  // who can edit it, is synced through its document (RichTextSync.tsx), merging everyone's
  // typing; otherwise the editor holds the form's value. Fields inside components stay local.
  const coEdit = useContext(CoEditingContext);
  const synced =
    coEdit &&
    props.name === props.field.apiId &&
    untrack(() => coEdit.entryId() !== null && coEdit.canEdit())
      ? coEdit
      : undefined;
  // The text was replaced from outside while synced: the editor reloaded it.
  const [replaced, setReplaced] = createSignal(false);
  // The value this editor last handed the form, so its echo isn't loaded back in.
  let emitted: unknown;

  /**
   * Starts the editor on `content`, replacing one that's running. A synced document may be
   * ahead of the draft the form loaded, so with `adopt` the form takes the editor's value.
   */
  const mount = (content: JSONContent | undefined, extra: AnyExtension[], adopt: boolean) => {
    if (!host) return;
    editor()?.destroy();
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
        ...(brand ? [BrandLint.configure({ linter: brand.linter, path: props.name })] : []),
        ...extra,
      ],
      content,
      editorProps: {
        attributes: {
          role: "textbox",
          "aria-multiline": "true",
          "aria-labelledby": ids.label,
          "aria-describedby": [ids.description, ids.error].join(" "),
          class: "rich-text min-h-40 px-3 py-2 outline-none",
        },
      },
      onUpdate: ({ editor: current }) => {
        const value = current.isEmpty ? null : current.getJSON();
        emitted = value;
        props.onValueChange(value);
      },
      onTransaction: () => setRevision(revision() + 1),
    });
    setEditor(instance);
    const value = instance.isEmpty ? null : instance.getJSON();
    if (
      adopt &&
      !isDeepEqual(
        value,
        untrack(() => props.value),
      )
    ) {
      emitted = value;
      props.onValueChange(value);
    }
  };

  onSettled(() => {
    if (!synced) {
      const initial = untrack(() => props.value);
      mount(typeof initial === "object" && initial !== null ? initial : undefined, [], false);
    }
    return () => editor()?.destroy();
  });

  // Content permissions and workflow locks: a locked field's text can't be edited
  // (entries/contentAccess.ts).
  const locked = useContext(LockedFields);
  createEffect(
    () => [editor(), locked?.(props.field.apiId) ?? false] as const,
    ([current, isLocked]) => current?.setEditable(!isLocked),
  );

  createEffect(
    () => [editor(), brand?.linter()] as const,
    ([current]) => {
      if (current) refreshBrandLint(current);
    },
  );

  // A value replaced from outside (copied from another locale, a translation, others' changes
  // merged into the form) is loaded into the editor; the editor's own changes come back as
  // `emitted` and are skipped. Synced, the replacement is an edit everyone receives.
  createEffect(
    () => props.value,
    (value) => {
      const current = editor();
      if (
        !current ||
        isDeepEqual(value, emitted) ||
        isDeepEqual(value, current.isEmpty ? null : current.getJSON())
      ) {
        return;
      }
      emitted = value;
      current.commands.setContent(typeof value === "object" && value !== null ? value : null, {
        emitUpdate: Boolean(synced),
      });
    },
  );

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
    if (!isSafeLinkHref(value)) {
      setLinkError("Use an http(s) or mailto link, or a path starting with /, # or ?");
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
    <div class="flex min-w-0 flex-col gap-1.5">
      <FieldHeading
        field={props.field}
        locale={props.locale}
        inherited={props.inherited}
        addon={props.addon}
        label={
          <span id={ids.label} class="text-sm font-medium">
            <FieldName field={props.field} />
          </span>
        }
      />
      <div
        class={`overflow-clip rounded-lg border bg-surface shadow-xs transition-[border-color,box-shadow] focus-within:border-[var(--ui-ring-border)] focus-within:ring-3 focus-within:ring-[var(--ui-ring)] ${
          props.error ? "border-red-400 dark:border-red-500/60" : "border-line"
        }`}
      >
        {/* Stays in view below the page's bars while long text scrolls. */}
        <div class="@container/toolbar sticky top-[var(--editor-sticky-top,0px)] z-[5] border-b border-line bg-surface/95 backdrop-blur-sm">
          <div
            role="toolbar"
            aria-label={`${props.label} formatting`}
            class="mx-1.5 my-1 flex flex-wrap items-center gap-x-2 gap-y-1 overflow-clip [overflow-clip-margin:3px]"
          >
            <div class={TOOL_GROUP}>
              <ToolButton
                label="Paragraph"
                active={active("paragraph")}
                onClick={() => run((e) => e.chain().focus().setParagraph().run())}
              >
                <ToolIcon name="paragraph" />
              </ToolButton>
              <For each={[1, 2, 3] as const}>
                {(level) => (
                  <ToolButton
                    label={`Heading ${level}`}
                    active={active("heading", { level })}
                    onClick={() => run((e) => e.chain().focus().toggleHeading({ level }).run())}
                  >
                    <ToolIcon name={`heading${level}`} />
                  </ToolButton>
                )}
              </For>
            </div>
            <div class={TOOL_GROUP}>
              <ToolButton
                label="Bold"
                active={active("bold")}
                onClick={() => run((e) => e.chain().focus().toggleBold().run())}
              >
                <ToolIcon name="bold" />
              </ToolButton>
              <ToolButton
                label="Italic"
                active={active("italic")}
                onClick={() => run((e) => e.chain().focus().toggleItalic().run())}
              >
                <ToolIcon name="italic" />
              </ToolButton>
              <ToolButton
                label="Underline"
                active={active("underline")}
                onClick={() => run((e) => e.chain().focus().toggleUnderline().run())}
              >
                <ToolIcon name="underline" />
              </ToolButton>
              <ToolButton
                label="Strikethrough"
                active={active("strike")}
                onClick={() => run((e) => e.chain().focus().toggleStrike().run())}
              >
                <ToolIcon name="strike" />
              </ToolButton>
              <ToolButton
                label="Inline code"
                active={active("code")}
                onClick={() => run((e) => e.chain().focus().toggleCode().run())}
              >
                <ToolIcon name="code" />
              </ToolButton>
              <Popover open={linkOpen()} onOpenChange={openLink}>
                <PopoverTrigger
                  aria-label="Link"
                  title="Link"
                  aria-pressed={active("link") ? "true" : "false"}
                  onMouseDown={(event) => event.preventDefault()}
                  class={TOOL_CLASS}
                >
                  <Icon name="link" />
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
            </div>
            <div class={TOOL_GROUP}>
              <ToolButton
                label="Bulleted list"
                active={active("bulletList")}
                onClick={() => run((e) => e.chain().focus().toggleBulletList().run())}
              >
                <ToolIcon name="bulletList" />
              </ToolButton>
              <ToolButton
                label="Numbered list"
                active={active("orderedList")}
                onClick={() => run((e) => e.chain().focus().toggleOrderedList().run())}
              >
                <ToolIcon name="orderedList" />
              </ToolButton>
              <ToolButton
                label="Quote"
                active={active("blockquote")}
                onClick={() => run((e) => e.chain().focus().toggleBlockquote().run())}
              >
                <ToolIcon name="quote" />
              </ToolButton>
              <ToolButton
                label="Code block"
                active={active("codeBlock")}
                onClick={() => run((e) => e.chain().focus().toggleCodeBlock().run())}
              >
                <ToolIcon name="codeBlock" />
              </ToolButton>
              <ToolButton
                label="Divider"
                onClick={() => run((e) => e.chain().focus().setHorizontalRule().run())}
              >
                <ToolIcon name="divider" />
              </ToolButton>
              <ToolButton
                label="Table"
                onClick={() =>
                  run((e) =>
                    e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
                  )
                }
              >
                <ToolIcon name="table" />
              </ToolButton>
              <Show when={canEmbed()}>
                <ToolButton label="Embed entry" onClick={() => setPicking(true)}>
                  <Icon name="layers" />
                  {/* Icon only while the toolbar is narrow, so the tools fit on fewer rows. */}
                  <span class="ml-1 hidden @2xl/toolbar:inline">Embed</span>
                </ToolButton>
              </Show>
            </div>
            <div class={`${TOOL_GROUP} ml-auto`}>
              <ToolButton
                label="Undo"
                disabled={!can((e) => e.can().undo())}
                onClick={() => run((e) => e.chain().focus().undo().run())}
              >
                <ToolIcon name="undo" />
              </ToolButton>
              <ToolButton
                label="Redo"
                disabled={!can((e) => e.can().redo())}
                onClick={() => run((e) => e.chain().focus().redo().run())}
              >
                <ToolIcon name="redo" />
              </ToolButton>
            </div>
          </div>
          <Show when={active("table")}>
            <div
              role="toolbar"
              aria-label="Table"
              class="flex flex-wrap items-center gap-0.5 border-t border-line bg-canvas/60 px-1.5 py-1"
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
        </div>
        <div
          dir={props.dir}
          class={editor() ? "" : "min-h-40"}
          ref={(element) => {
            host = element;
          }}
        />
      </div>
      <Show when={replaced()}>
        <p
          role="status"
          class="m-0 flex items-start gap-1.5 text-xs text-amber-700 dark:text-amber-300"
        >
          <Icon name="history" class="mt-px size-3.5 shrink-0" />
          <span class="min-w-0 flex-1">
            This text was changed outside the editor (an API write, a restored version or an
            approved suggestion) and has been reloaded. Typing that hadn't synced yet was dropped.
          </span>
          <button type="button" class="link shrink-0 text-xs" onClick={() => setReplaced(false)}>
            Dismiss
          </button>
        </p>
      </Show>
      <Show when={synced}>
        {(coEditing) => (
          <RichTextSync
            coEdit={coEditing()}
            field={props.field}
            editor={editor}
            mount={(content, extensions) => mount(content, extensions, true)}
            onReset={() => setReplaced(true)}
          />
        )}
      </Show>
      <FieldFooter id={props.name} description={props.description} error={props.error} />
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
        class="fixed m-0 max-h-80 w-64 overflow-y-auto rounded-[0.625rem] border border-line bg-surface p-1 shadow-lg"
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
              class="flex cursor-pointer flex-col rounded-md px-2 py-1.5 text-sm aria-selected:bg-brand-soft"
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
