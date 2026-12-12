import type { JSX } from "@solidjs/web";
import { useQueryClient } from "@tanstack/solid-query";
import { convexQuery } from "@tessera-cms/convex-solid";
import {
  COMPONENT_EMBED_TYPES,
  componentItemOf,
  type FieldDef,
  isDeepEqual,
  isSafeLinkHref,
  type ModelDef,
} from "@tessera-cms/core";
import { Button, Icon, TextField } from "@tessera-cms/ui";
import { type AnyExtension, Editor, type JSONContent } from "@tiptap/core";
import { TableKit } from "@tiptap/extension-table";
import { Placeholder } from "@tiptap/extensions";
import { NodeSelection } from "@tiptap/pm/state";
import StarterKit from "@tiptap/starter-kit";
import { createDialogController } from "@ui-sdk/solid/dialog";
import {
  Menu,
  MenuCheckboxItem,
  MenuContent,
  MenuItem,
  MenuItemIcon,
  MenuItemIndicator,
  MenuTrigger,
} from "@ui-sdk/solid/menu";
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/solid/popover";
import {
  createEffect,
  createSignal,
  For,
  onCleanup,
  onSettled,
  Show,
  untrack,
  useContext,
} from "solid-js";
import { AssetPicker } from "~/components/assets/AssetField";
import { useEntryBrand } from "~/components/brand/EntryBrand";
import { LockedFields } from "~/components/entries/contentAccess";
import { EntryDrawer } from "~/components/entries/EntryDrawer";
import { EntryPicker } from "~/components/entries/EntryPicker";
import { FieldFooter, FieldHeading, FieldName } from "~/components/entries/FieldInput";
import { blockSummary, componentByApiId, toFormValues } from "~/components/entries/formValues";
import { CoEditingContext } from "~/components/entries/liveEditing";
import { t } from "~/i18n";
import { api, type Id } from "~/lib/convex";
import type { FormErrors } from "~/lib/form";
import { useWorkspace } from "~/lib/workspace";
import { BrandLint, refreshBrandLint } from "./brandLint";
import {
  AssetEmbedDialog,
  type AssetEmbedEdit,
  ComponentEmbedDialog,
  type ComponentEmbedEdit,
} from "./EmbedDialogs";
import { AssetEmbed, ComponentEmbed, componentPaste, InlineComponentEmbed } from "./embedNodes";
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
  "relative flex items-center gap-0.5 not-first:before:absolute not-first:before:top-1.5 not-first:before:bottom-1.5 not-first:before:-start-[4.5px] not-first:before:w-px not-first:before:bg-line";

/** A toolbar button that can also move into the "More" menu when the toolbar is narrow. */
type Tool = {
  label: string;
  icon: () => JSX.Element;
  /** Shown beside the icon while the toolbar is wide (embed buttons). */
  text?: string;
  active?: () => boolean;
  disabled?: () => boolean;
  run: () => void;
};

/** The groups that overflow into "More", in the order they leave the row. Marks always stay. */
const OVERFLOW_ORDER = ["history", "insert", "blocks"] as const;
type OverflowGroup = (typeof OVERFLOW_ORDER)[number];
/** The toolbar's `gap-x-2`. */
const GROUP_GAP = 8;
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
  /** The entry form's errors, for the fields of embedded components (`body.components[0].x`). */
  errors?: FormErrors | undefined;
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
  // Asset and component embeds (docs/RICH-TEXT.md, EmbedDialogs.tsx).
  const [pickingAsset, setPickingAsset] = createSignal(false);
  const assetEdit = createDialogController<AssetEmbedEdit>();
  const componentEdit = createDialogController<ComponentEmbedEdit>();
  let host: HTMLDivElement | undefined;
  let slashMenu: HTMLDivElement | undefined;

  const ids = {
    label: `${props.name}-label`,
    description: `${props.name}-description`,
    error: `${props.name}-error`,
  };
  const embedModelIds = () => props.field.config?.allowedModelIds ?? [];
  const canEmbed = () => embedModelIds().length > 0;
  const canEmbedAssets = () => props.field.config?.allowAssetEmbeds === true;
  const componentIds = () => props.field.config?.allowedComponentIds ?? [];
  const canEmbedComponents = () => componentIds().length > 0;
  /** The field's error, or a pointer to errors inside its embedded components. */
  const error = () =>
    props.error ??
    (Object.keys(props.errors ?? {}).some((path) => path.startsWith(`${props.name}.components[`))
      ? t("richTextEditor.aComponentInTheTextHas")
      : undefined);
  /** The apiIds of the components the field embeds, for paste handling. */
  const componentApiIds = () =>
    workspace()
      .snapshot.models.filter((model) => componentIds().includes(model.id))
      .map((model) => model.apiId);
  /**
   * Where the API reports errors of the component embedded at `pos` (or inserted there): the
   * field's path, then its index among the document's component embeds.
   */
  const componentPath = (pos: number) => {
    let index = 0;
    editor()?.state.doc.descendants((node, at) => {
      if (at >= pos) return false;
      if (COMPONENT_EMBED_TYPES[node.type.name]) index += 1;
      return true;
    });
    return `${props.name}.components[${index}]`;
  };
  const openComponent = (pos: number | null, inline: boolean) => {
    const node = pos === null ? null : editor()?.state.doc.nodeAt(pos);
    const item = node ? componentItemOf(node.attrs) : null;
    void componentEdit.open({
      payload: {
        pos,
        inline: node ? node.type.name === "inlineComponentEmbed" : inline,
        item: item ? { id: item.id ?? null, component: item.component, data: item.data } : null,
        path: componentPath(pos ?? editor()?.state.selection.from ?? 0),
      },
    });
  };
  const openAsset = (pos: number) => {
    const node = editor()?.state.doc.nodeAt(pos);
    if (!node) return;
    const text = (value: unknown) => (typeof value === "string" ? value : "");
    void describeAsset(text(node.attrs.assetId)).then((found) =>
      assetEdit.open({
        payload: {
          pos,
          fileName: found?.fileName ?? t("common.asset"),
          alt: text(node.attrs.alt),
          caption: text(node.attrs.caption),
        },
      }),
    );
  };
  /**
   * Inserts an embed at the cursor; with an embed selected (as after inserting one), after it
   * rather than over it.
   *
   * Embeds are picked in modal dialogs, which on closing put focus and the caret back where they
   * were when the dialog opened: before the new embed. The editor would then read that caret as
   * its selection, so typing on would land in front of the embed. When focus returns, the
   * selection after the embed is put back.
   */
  const insertEmbed = (content: JSONContent) =>
    run((e) => {
      const { selection } = e.state;
      const away = !e.view.hasFocus();
      if (selection instanceof NodeSelection) {
        e.chain().focus().insertContentAt(selection.to, content).run();
      } else {
        e.chain().focus().insertContent(content).run();
      }
      if (!away) return;
      const bookmark = e.state.selection.getBookmark();
      const dom = e.view.dom;
      const stop = () => {
        dom.removeEventListener("focus", restore);
        clearTimeout(timer);
      };
      // The dialog sets the caret right after focusing, in the same task.
      const restore = () => {
        stop();
        queueMicrotask(() => {
          if (!e.isDestroyed)
            e.view.dispatch(e.state.tr.setSelection(bookmark.resolve(e.state.doc)));
        });
      };
      const timer = setTimeout(stop, 1000);
      dom.addEventListener("focus", restore);
    });
  /** Replaces attributes of the node at `pos`. */
  const setAttrs = (pos: number, attrs: Record<string, unknown>) =>
    run((e) =>
      e
        .chain()
        .focus()
        .command(({ tr }) => {
          const node = tr.doc.nodeAt(pos);
          if (!node) return false;
          tr.setNodeMarkup(pos, undefined, { ...node.attrs, ...attrs });
          return true;
        })
        .run(),
    );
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
  const describeAsset = async (assetId: string) => {
    const [found] = await queryClient.query(
      convexQuery(api.assets.getMany, {
        environmentId: workspace().environment._id,
        assetIds: [assetId],
      }),
    );
    return found
      ? { fileName: found.fileName, url: found.url, image: found.kind === "image" }
      : null;
  };
  const modelOf = (apiId: string) =>
    workspace().snapshot.models.find((model) => model.apiId === apiId);
  const describeComponent = (apiId: string, data: Record<string, unknown>) => {
    const { snapshot } = workspace();
    const component = componentByApiId(snapshot, apiId);
    return component
      ? {
          name: component.displayName,
          summary: blockSummary(component, toFormValues(component, snapshot, data)),
        }
      : null;
  };

  const slashItems = (): SlashItem[] => [
    {
      title: t("richTextEditor.text"),
      description: t("richTextEditor.aPlainParagraph"),
      keywords: t("richTextEditor.paragraphP"),
      run: (e, range) => e.chain().focus().deleteRange(range).setParagraph().run(),
    },
    ...([1, 2, 3] as const).map((level) => ({
      title: t("richTextEditor.heading", { level }),
      description:
        level === 1
          ? t("richTextEditor.pageTitle")
          : level === 2
            ? t("richTextEditor.section")
            : t("richTextEditor.subsection"),
      keywords: t("richTextEditor.hTitle", { level }),
      run: (e: Editor, range: { from: number; to: number }) =>
        e.chain().focus().deleteRange(range).setHeading({ level }).run(),
    })),
    {
      title: t("richTextEditor.bulletedList"),
      description: t("richTextEditor.aListWithBullets"),
      keywords: t("richTextEditor.ulUnordered"),
      run: (e, range) => e.chain().focus().deleteRange(range).toggleBulletList().run(),
    },
    {
      title: t("richTextEditor.numberedList"),
      description: t("richTextEditor.aListWithNumbers"),
      keywords: t("richTextEditor.olOrdered"),
      run: (e, range) => e.chain().focus().deleteRange(range).toggleOrderedList().run(),
    },
    {
      title: t("richTextEditor.quote"),
      description: t("richTextEditor.aQuotation"),
      keywords: "blockquote",
      run: (e, range) => e.chain().focus().deleteRange(range).toggleBlockquote().run(),
    },
    {
      title: t("richTextEditor.codeBlock"),
      description: t("richTextEditor.codeInAMonospaceBlock"),
      keywords: t("richTextEditor.preSnippet"),
      run: (e, range) => e.chain().focus().deleteRange(range).toggleCodeBlock().run(),
    },
    {
      title: t("richTextEditor.table"),
      description: t("richTextEditor.a33TableWithA"),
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
      title: t("richTextEditor.divider"),
      description: t("richTextEditor.aHorizontalRule"),
      keywords: t("richTextEditor.hrLineSeparator"),
      run: (e, range) => e.chain().focus().deleteRange(range).setHorizontalRule().run(),
    },
    ...(canEmbedAssets()
      ? [
          {
            title: t("common.asset"),
            description: t("richTextEditor.anImageOrFileFromThe"),
            keywords: t("richTextEditor.imagePicturePhotoFileMedia"),
            run: (e: Editor, range: { from: number; to: number }) => {
              e.chain().focus().deleteRange(range).run();
              setPickingAsset(true);
            },
          },
        ]
      : []),
    ...(canEmbedComponents()
      ? [
          {
            title: t("common.component"),
            description: t("richTextEditor.aComponentBlockInTheText"),
            keywords: t("richTextEditor.blockCalloutEmbed"),
            run: (e: Editor, range: { from: number; to: number }) => {
              e.chain().focus().deleteRange(range).run();
              openComponent(null, false);
            },
          },
          {
            title: t("richTextEditor.inlineComponent"),
            description: t("richTextEditor.aComponentInsideTheLineOf"),
            keywords: t("richTextEditor.inlineEmbed"),
            run: (e: Editor, range: { from: number; to: number }) => {
              e.chain().focus().deleteRange(range).run();
              openComponent(null, true);
            },
          },
        ]
      : []),
    ...(canEmbed()
      ? [
          {
            title: t("richTextEditor.embedEntry"),
            description: t("richTextEditor.showAnotherEntryInTheText"),
            keywords: t("richTextEditor.referenceLinkEntry"),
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
        Placeholder.configure({ placeholder: t("richTextEditor.writeOrTypeForBlocks") }),
        Embed.configure({
          describe: async (entryId) => {
            const found = await summary(entryId);
            return found
              ? {
                  title: found.title ?? t("common.untitled"),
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
        // Embeds the field allows; others aren't in the schema, so pasting drops them.
        ...(canEmbedAssets()
          ? [AssetEmbed.configure({ describe: describeAsset, edit: openAsset })]
          : []),
        ...(canEmbedComponents()
          ? [
              ComponentEmbed.configure({
                describe: describeComponent,
                edit: (pos) => openComponent(pos, false),
              }),
              InlineComponentEmbed.configure({
                describe: describeComponent,
                edit: (pos) => openComponent(pos, true),
              }),
              componentPaste(componentApiIds),
            ]
          : []),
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
    // Arrow keys move the highlight past the menu's scroll height; keep it in view.
    slashMenu
      .querySelector('[role="option"][aria-selected="true"]')
      ?.scrollIntoView({ block: "nearest" });
  });

  // Errors inside embedded components (`body.components[n].x`) show on their cards: the count
  // and the first message. Node views are plain DOM, so they're marked after every transaction.
  createEffect(
    () => {
      revision();
      const prefix = `${props.name}.components[`;
      const byIndex: Record<number, string[]> = {};
      for (const [path, message] of Object.entries(props.errors ?? {})) {
        if (!path.startsWith(prefix)) continue;
        const index = Number.parseInt(path.slice(prefix.length), 10);
        if (Number.isInteger(index)) byIndex[index] = [...(byIndex[index] ?? []), message];
      }
      return { view: editor()?.view.dom, byIndex };
    },
    ({ view, byIndex }) => {
      if (!view) return;
      view.querySelectorAll("[data-component]").forEach((card, index) => {
        const messages = byIndex[index] ?? [];
        const summary =
          messages.length === 0
            ? ""
            : t("richTextEditor.problems", { count: messages.length, value: messages[0] });
        card.toggleAttribute("data-invalid", messages.length > 0);
        card.setAttribute("title", summary);
        const text = card.querySelector("[data-embed-text]");
        let note = card.querySelector("[data-embed-errors]");
        if (!summary || !text) {
          note?.remove();
          return;
        }
        if (!note) {
          note = document.createElement("span");
          note.setAttribute("data-embed-errors", "");
          note.setAttribute("role", "alert");
          note.className = "truncate text-xs text-red-600 dark:text-red-400";
          text.append(note);
        }
        note.textContent = summary;
      });
    },
  );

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
      setLinkError(t("richTextEditor.useAnHttpSOrMailto"));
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

  const tools: Record<OverflowGroup, () => Tool[]> = {
    blocks: () => [
      {
        label: t("richTextEditor.paragraph"),
        icon: () => <ToolIcon name="paragraph" />,
        active: () => active("paragraph"),
        run: () => run((e) => e.chain().focus().setParagraph().run()),
      },
      ...([1, 2, 3] as const).map(
        (level): Tool => ({
          label: t("richTextEditor.heading", { level }),
          icon: () => <ToolIcon name={`heading${level}`} />,
          active: () => active("heading", { level }),
          run: () => run((e) => e.chain().focus().toggleHeading({ level }).run()),
        }),
      ),
    ],
    insert: () => [
      {
        label: t("richTextEditor.bulletedList"),
        icon: () => <ToolIcon name="bulletList" />,
        active: () => active("bulletList"),
        run: () => run((e) => e.chain().focus().toggleBulletList().run()),
      },
      {
        label: t("richTextEditor.numberedList"),
        icon: () => <ToolIcon name="orderedList" />,
        active: () => active("orderedList"),
        run: () => run((e) => e.chain().focus().toggleOrderedList().run()),
      },
      {
        label: t("richTextEditor.quote"),
        icon: () => <ToolIcon name="quote" />,
        active: () => active("blockquote"),
        run: () => run((e) => e.chain().focus().toggleBlockquote().run()),
      },
      {
        label: t("richTextEditor.codeBlock"),
        icon: () => <ToolIcon name="codeBlock" />,
        active: () => active("codeBlock"),
        run: () => run((e) => e.chain().focus().toggleCodeBlock().run()),
      },
      {
        label: t("richTextEditor.divider"),
        icon: () => <ToolIcon name="divider" />,
        run: () => run((e) => e.chain().focus().setHorizontalRule().run()),
      },
      {
        label: t("richTextEditor.table"),
        icon: () => <ToolIcon name="table" />,
        run: () =>
          run((e) =>
            e.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run(),
          ),
      },
      ...(canEmbed()
        ? [
            {
              label: t("richTextEditor.embedEntry"),
              icon: () => <Icon name="layers" />,
              text: t("richTextEditor.embed"),
              run: () => setPicking(true),
            },
          ]
        : []),
      ...(canEmbedAssets()
        ? [
            {
              label: t("richTextEditor.insertAsset"),
              icon: () => <Icon name="image" />,
              text: t("common.asset"),
              run: () => setPickingAsset(true),
            },
          ]
        : []),
      ...(canEmbedComponents()
        ? [
            {
              label: t("richTextEditor.insertComponent"),
              icon: () => <Icon name="box" />,
              text: t("common.component"),
              run: () => openComponent(null, false),
            },
          ]
        : []),
    ],
    history: () => [
      {
        label: t("common.undo"),
        icon: () => <ToolIcon name="undo" />,
        disabled: () => !can((e) => e.can().undo()),
        run: () => run((e) => e.chain().focus().undo().run()),
      },
      {
        label: t("richTextEditor.redo"),
        icon: () => <ToolIcon name="redo" />,
        disabled: () => !can((e) => e.can().redo()),
        run: () => run((e) => e.chain().focus().redo().run()),
      },
    ],
  };

  // The toolbar keeps one row: groups that don't fit move into "More", history first. Each
  // group's width is remembered from when it was last shown, so hidden groups can come back.
  const [overflowCount, setOverflowCount] = createSignal(0);
  const overflowed = (group: OverflowGroup) => OVERFLOW_ORDER.indexOf(group) < overflowCount();
  let toolbarEl: HTMLDivElement | undefined;
  let marksEl: HTMLDivElement | undefined;
  let moreEl: HTMLButtonElement | undefined;
  const groupEls: Partial<Record<OverflowGroup, HTMLDivElement>> = {};
  const widths: Partial<Record<OverflowGroup | "marks" | "more", number>> = {};
  const fit = () => {
    if (!toolbarEl) return;
    for (const [key, el] of [
      ...Object.entries(groupEls),
      ["marks", marksEl],
      ["more", moreEl],
    ] as const) {
      if (el && el.offsetWidth > 0) widths[key as keyof typeof widths] = el.offsetWidth;
    }
    const available = toolbarEl.clientWidth;
    const rowWidth = (count: number) => {
      const shown = OVERFLOW_ORDER.slice(count).map((group) => widths[group] ?? 0);
      if (count > 0) shown.push(widths.more ?? 32);
      shown.push(widths.marks ?? 0);
      return shown.reduce((sum, width) => sum + width, 0) + GROUP_GAP * (shown.length - 1);
    };
    let count = 0;
    while (count < OVERFLOW_ORDER.length && rowWidth(count) > available) count++;
    setOverflowCount(count);
  };
  let resizeObserver: ResizeObserver | undefined;
  onSettled(() => {
    resizeObserver = new ResizeObserver(fit);
    for (const el of [toolbarEl, marksEl, ...Object.values(groupEls)]) {
      if (el) resizeObserver.observe(el);
    }
  });
  onCleanup(() => resizeObserver?.disconnect());

  const ToolGroup = (groupProps: { group: OverflowGroup; class?: string }) => (
    <div
      ref={(el) => {
        groupEls[groupProps.group] = el;
      }}
      class={`${TOOL_GROUP} ${groupProps.class ?? ""} ${overflowed(groupProps.group) ? "hidden" : ""}`}
    >
      <For each={tools[groupProps.group]()}>
        {(tool) => (
          <ToolButton
            label={tool.label}
            active={tool.active?.()}
            disabled={tool.disabled?.()}
            onClick={tool.run}
          >
            {tool.icon()}
            <Show when={tool.text}>
              {/* Icon only while the toolbar is narrow, so the tools fit. */}
              <span class="ms-1 hidden @2xl/toolbar:inline">{tool.text}</span>
            </Show>
          </ToolButton>
        )}
      </For>
    </div>
  );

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
          error() ? "border-red-400 dark:border-red-500/60" : "border-line"
        }`}
      >
        {/* Stays in view below the page's bars while long text scrolls. */}
        <div class="@container/toolbar sticky top-[var(--editor-sticky-top,0px)] z-[5] border-b border-line bg-surface/95 backdrop-blur-sm">
          <div
            ref={toolbarEl}
            role="toolbar"
            aria-label={t("richTextEditor.formatting", { label: props.label })}
            class="mx-1.5 my-1 flex flex-nowrap items-center gap-x-2 overflow-clip [overflow-clip-margin:3px]"
          >
            <ToolGroup group="blocks" />
            <div ref={marksEl} class={TOOL_GROUP}>
              <ToolButton
                label={t("richTextEditor.bold")}
                active={active("bold")}
                onClick={() => run((e) => e.chain().focus().toggleBold().run())}
              >
                <ToolIcon name="bold" />
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.italic")}
                active={active("italic")}
                onClick={() => run((e) => e.chain().focus().toggleItalic().run())}
              >
                <ToolIcon name="italic" />
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.underline")}
                active={active("underline")}
                onClick={() => run((e) => e.chain().focus().toggleUnderline().run())}
              >
                <ToolIcon name="underline" />
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.strikethrough")}
                active={active("strike")}
                onClick={() => run((e) => e.chain().focus().toggleStrike().run())}
              >
                <ToolIcon name="strike" />
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.inlineCode")}
                active={active("code")}
                onClick={() => run((e) => e.chain().focus().toggleCode().run())}
              >
                <ToolIcon name="code" />
              </ToolButton>
              <Popover open={linkOpen()} onOpenChange={openLink}>
                <PopoverTrigger
                  aria-label={t("richTextEditor.link")}
                  title={t("richTextEditor.link")}
                  aria-pressed={active("link") ? "true" : "false"}
                  onMouseDown={(event) => event.preventDefault()}
                  class={TOOL_CLASS}
                >
                  <Icon name="link" />
                </PopoverTrigger>
                <PopoverContent class="w-80">
                  {/* Enter in the URL applies it, like the button; a form can't nest in the
                      entry form this editor may sit in. */}
                  <fieldset
                    class="m-0 flex min-w-0 flex-col gap-3 border-0 p-0"
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" || !(event.target instanceof HTMLInputElement)) {
                        return;
                      }
                      event.preventDefault();
                      applyLink();
                    }}
                  >
                    <PopoverTitle class="text-sm font-semibold">
                      {t("richTextEditor.link")}
                    </PopoverTitle>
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
                          {t("richTextEditor.removeLink")}
                        </Button>
                      </Show>
                      <Button variant="solid" onClick={applyLink}>
                        {t("common.apply")}
                      </Button>
                    </div>
                  </fieldset>
                </PopoverContent>
              </Popover>
            </div>
            <ToolGroup group="insert" />
            <ToolGroup group="history" class="ms-auto" />
            <Show when={overflowCount() > 0}>
              <div class={`${TOOL_GROUP} ms-auto`}>
                <Menu>
                  <MenuTrigger
                    ref={moreEl}
                    aria-label={t("richTextEditor.moreTools")}
                    title={t("richTextEditor.moreTools")}
                    onMouseDown={(event) => event.preventDefault()}
                    class={TOOL_CLASS}
                  >
                    <Icon name="ellipsis" />
                  </MenuTrigger>
                  <MenuContent align="end" class="min-w-52">
                    <For each={OVERFLOW_ORDER.filter(overflowed).toReversed()}>
                      {(group) => (
                        <For each={tools[group]()}>
                          {(tool) => (
                            <Show
                              when={tool.active}
                              fallback={
                                <MenuItem disabled={tool.disabled?.()} onSelect={tool.run}>
                                  <MenuItemIcon>{tool.icon()}</MenuItemIcon>
                                  {tool.label}
                                </MenuItem>
                              }
                            >
                              {(isActive) => (
                                <MenuCheckboxItem
                                  value={tool.label}
                                  checked={isActive()()}
                                  onCheckedChange={() => tool.run()}
                                >
                                  <MenuItemIcon>{tool.icon()}</MenuItemIcon>
                                  {tool.label}
                                  <MenuItemIndicator class="ms-auto">
                                    <Icon name="check" class="size-3.5" />
                                  </MenuItemIndicator>
                                </MenuCheckboxItem>
                              )}
                            </Show>
                          )}
                        </For>
                      )}
                    </For>
                  </MenuContent>
                </Menu>
              </div>
            </Show>
          </div>
          <Show when={active("table")}>
            <div
              role="toolbar"
              aria-label={t("richTextEditor.table")}
              class="flex flex-wrap items-center gap-0.5 border-t border-line bg-canvas/60 px-1.5 py-1"
            >
              <ToolButton
                label={t("richTextEditor.addRowAbove")}
                onClick={() => run((e) => e.chain().focus().addRowBefore().run())}
              >
                {t("richTextEditor.rowAbove")}
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.addRowBelow")}
                onClick={() => run((e) => e.chain().focus().addRowAfter().run())}
              >
                {t("richTextEditor.rowBelow")}
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.addColumnLeft")}
                onClick={() => run((e) => e.chain().focus().addColumnBefore().run())}
              >
                {t("richTextEditor.columnLeft")}
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.addColumnRight")}
                onClick={() => run((e) => e.chain().focus().addColumnAfter().run())}
              >
                {t("richTextEditor.columnRight")}
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.toggleHeaderRow")}
                onClick={() => run((e) => e.chain().focus().toggleHeaderRow().run())}
              >
                {t("richTextEditor.headerRow")}
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.deleteRow")}
                onClick={() => run((e) => e.chain().focus().deleteRow().run())}
              >
                {t("richTextEditor.row")}
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.deleteColumn")}
                onClick={() => run((e) => e.chain().focus().deleteColumn().run())}
              >
                {t("richTextEditor.column")}
              </ToolButton>
              <ToolButton
                label={t("richTextEditor.deleteTable")}
                onClick={() => run((e) => e.chain().focus().deleteTable().run())}
              >
                {t("richTextEditor.deleteTable")}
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
          <span class="min-w-0 flex-1">{t("richTextEditor.thisTextWasChangedOutsideThe")}</span>
          <button type="button" class="link shrink-0 text-xs" onClick={() => setReplaced(false)}>
            {t("common.dismiss")}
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
      <FieldFooter id={props.name} description={props.description} error={error()} />
      <div
        ref={(element) => {
          slashMenu = element;
        }}
        popover="manual"
        role="listbox"
        aria-label={t("richTextEditor.insertABlock")}
        style={{
          top: `${(slash()?.rect?.bottom ?? 0) + 6}px`,
          left: `${slash()?.rect?.left ?? 0}px`,
        }}
        class="fixed m-0 max-h-80 w-64 overflow-y-auto rounded-[0.625rem] border border-line bg-surface p-1 shadow-lg"
      >
        <For
          each={slash()?.items ?? []}
          fallback={
            <p class="m-0 px-2 py-1.5 text-sm text-muted">{t("richTextEditor.noMatchingBlocks")}</p>
          }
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
          title={t("richTextEditor.embedAnEntry")}
          modelIds={embedModelIds()}
          locale={props.locale}
          multiple={false}
          excludeIds={[]}
          onPick={([entryId]) => {
            if (entryId) {
              insertEmbed({ type: "embed", attrs: { entryId } });
            }
          }}
        />
      </Show>
      <Show when={canEmbedAssets()}>
        <AssetPicker
          open={pickingAsset()}
          onOpenChange={setPickingAsset}
          title={t("richTextEditor.insertAnAsset")}
          allowedMimeTypes={props.field.config?.allowedMimeTypes}
          assetRules={props.field.config?.assetRules}
          multiple={false}
          onPick={([assetId]) => {
            if (assetId) {
              insertEmbed({ type: "assetEmbed", attrs: { assetId, alt: null, caption: null } });
            }
          }}
        />
        <AssetEmbedDialog controller={assetEdit} onSave={setAttrs} />
      </Show>
      <Show when={canEmbedComponents()}>
        <ComponentEmbedDialog
          controller={componentEdit}
          field={props.field}
          locale={props.locale}
          errors={props.errors ?? {}}
          onSave={(edit, item) => {
            if (edit.pos !== null) {
              setAttrs(edit.pos, { ...item });
              return;
            }
            insertEmbed({
              type: edit.inline ? "inlineComponentEmbed" : "componentEmbed",
              attrs: item,
            });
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
