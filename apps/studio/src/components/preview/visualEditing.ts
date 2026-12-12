import type { FieldDef, ModelDef, SchemaSnapshot } from "@tessera-cms/core";
import {
  type BlockOp,
  type BlockType,
  type EditingContext,
  type FieldTarget,
  isFieldPath,
  parsePreviewMessage,
  type StudioMessage,
  studioEnvelope,
} from "@tessera-cms/visual-editing/protocol";
import { toast } from "@ui-sdk/solid/toast";
import { type Accessor, createSignal } from "solid-js";
import {
  blockValuesOf,
  componentByApiId,
  type FormValues,
  initialData,
  newBlock,
} from "~/components/entries/formValues";
import { t } from "~/i18n";

/**
 * Visual editing (docs/VISUAL-EDITING.md), the Studio's side: the preview frame runs the overlay
 * of `@tessera-cms/visual-editing`, which talks to the bridge here. A click in the preview focuses
 * the field in the editor; a field focused in the editor is highlighted in the preview; block
 * controls in the preview change the entry's block lists through the form (autosave saves).
 */

/** A field clicked in the preview: its entry, path, model and locale. */
export type FocusRequest = FieldTarget & { model: string; locale: string };

/** What the editor lets the preview do with it. */
export interface EditorHandle {
  /** Brings a field (`title`, `blocks[2].heading`, `blocks[2]`) into view and focuses it. */
  focusField(path: string): void;
  /** Applies a block operation from the preview to the form. */
  applyBlockOp(op: BlockOp): void;
}

/** Ties an entry's editor to its preview: shared by the page's editor and preview sheet. */
export interface VisualEditingLink {
  /** The editor attaches once mounted; returns the detach. */
  attach(handle: EditorHandle): () => void;
  /** The editor reports the field that got focus. */
  fieldFocused(path: string): void;
  /** The field focused last in the editor, for the preview to highlight. */
  focused: Accessor<{ path: string } | null>;
  /** Focuses a field now, or once the editor attaches (after a locale switch, say). */
  focusWhenReady(path: string): void;
  handle(): EditorHandle | null;
}

export function createVisualEditingLink(): VisualEditingLink {
  let handle: EditorHandle | null = null;
  let pending: string | null = null;
  const [focused, setFocused] = createSignal<{ path: string } | null>(null);
  return {
    attach: (next) => {
      handle = next;
      if (pending) next.focusField(pending);
      pending = null;
      return () => {
        if (handle === next) handle = null;
      };
    },
    // A new object each time, so focusing the same field again highlights it again.
    fieldFocused: (path) => setFocused({ path }),
    focused,
    focusWhenReady: (path) => {
      if (handle) handle.focusField(path);
      else pending = path;
    },
    handle: () => handle,
  };
}

/** The field path of a focused element inside a field's editor; `apiId` when it's the field. */
export function focusedPath(target: EventTarget | null, apiId: string): string {
  if (!(target instanceof Element)) return apiId;
  const named = target.closest("[name]")?.getAttribute("name");
  if (
    named &&
    (named === apiId || named.startsWith(`${apiId}.`) || named.startsWith(`${apiId}[`))
  ) {
    return isFieldPath(named) ? named : apiId;
  }
  // A block's header toggles its body, `<path>-body`.
  const body = target.closest("[aria-controls$='-body']")?.getAttribute("aria-controls");
  const block = body?.slice(0, -"-body".length);
  return block && isFieldPath(block) && block.startsWith(apiId) ? block : apiId;
}

/**
 * A field path with its blocks named the other way, through the form's blocks: by item id
 * (`blocks[id=cmp_x1y2z3].heading`, as content source maps name them, so the path survives
 * reordering) or by position (`blocks[2].heading`, as the form's fields are named). A block the
 * form doesn't have keeps its name.
 */
export function blockPath(values: FormValues, path: string, to: "id" | "index"): string {
  let value: unknown = values;
  let result = "";
  for (const [segment, index, id, name] of path.matchAll(
    /\[(\d+)\]|\[id=([^\]]+)\]|\.?([A-Za-z][A-Za-z0-9_]*)/g,
  )) {
    if (name !== undefined) {
      // A name is a field of the block reached so far, or of the entry at the start.
      const [item] = blockValuesOf(value);
      const fields: Record<string, unknown> =
        item && !Array.isArray(value)
          ? item.data
          : typeof value === "object" && value !== null && !Array.isArray(value)
            ? { ...value }
            : {};
      value = fields[name];
      result += result ? `.${name}` : name;
      continue;
    }
    const blocks = blockValuesOf(value);
    const at = index !== undefined ? Number(index) : blocks.findIndex((block) => block.id === id);
    const block = blocks[at];
    value = block;
    result += !block ? segment : to === "id" ? `[id=${block.id}]` : `[${at}]`;
  }
  return result;
}

/** Field names by path without indices, for the preview's hover labels. */
function labelsOf(model: ModelDef, snapshot: SchemaSnapshot): Record<string, string> {
  const labels: Record<string, string> = {};
  const walk = (fields: readonly FieldDef[], prefix: string, depth: number) => {
    for (const field of fields) {
      const path = `${prefix}${field.apiId}`;
      labels[path] ??= field.displayName;
      if (field.type !== "component" || depth >= 3) continue;
      for (const id of field.config?.allowedComponentIds ?? []) {
        const component = snapshot.models.find((candidate) => candidate.id === id);
        if (component) walk(component.fields, `${path}.`, depth + 1);
      }
    }
  };
  walk(model.fields, "", 0);
  return labels;
}

/** What the preview needs to know about the entry being edited. */
export function editingContext(
  model: ModelDef,
  snapshot: SchemaSnapshot,
  entry: string,
  locale: string,
): EditingContext {
  const blockFields: Record<string, BlockType[]> = {};
  for (const field of model.fields) {
    if (field.type !== "component" || !field.list) continue;
    blockFields[field.apiId] = (field.config?.allowedComponentIds ?? []).flatMap((id) => {
      const component = snapshot.models.find((candidate) => candidate.id === id);
      return component ? [{ apiId: component.apiId, displayName: component.displayName }] : [];
    });
  }
  return { entry, model: model.apiId, locale, blockFields, labels: labelsOf(model, snapshot) };
}

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

/** Briefly rings `el` in the brand colour. */
function flash(el: Element) {
  const brand = getComputedStyle(document.documentElement).getPropertyValue("--color-brand").trim();
  const ring = brand || "rgb(99 102 241)";
  el.animate(
    [
      { boxShadow: `0 0 0 3px color-mix(in srgb, ${ring} 45%, transparent)`, borderRadius: "8px" },
      { boxShadow: `0 0 0 3px color-mix(in srgb, ${ring} 0%, transparent)`, borderRadius: "8px" },
    ],
    { duration: 1800, easing: "ease-out" },
  );
}

/**
 * The editor's side of the link: it finds a field by path in the form (opening its tab and the
 * blocks around it first), and changes block lists through the form's values.
 */
export function createEditorHandle(args: {
  form: () => HTMLFormElement | undefined;
  model: () => ModelDef;
  snapshot: () => SchemaSnapshot;
  entryId: () => string | null;
  values: () => FormValues;
  setValue: (apiId: string, value: unknown) => void;
  /** Opens the tab holding a top-level field. */
  showField: (apiId: string) => void;
  /** Whether the form may be changed now. */
  canEdit: () => boolean;
}): EditorHandle {
  const find = (form: HTMLFormElement, path: string) =>
    form.querySelector(`[name="${CSS.escape(path)}"]`) ??
    form.querySelector(`[aria-controls="${CSS.escape(`${path}-body`)}"]`) ??
    form.querySelector(`[id="${CSS.escape(`${path}-label`)}"]`) ??
    // Fields without a named input (code, …): their wrapper.
    form.querySelector(`[data-field="${CSS.escape(path)}"]`);
  const focusable = (element: Element | null | undefined): element is HTMLElement =>
    element instanceof HTMLElement &&
    (element.tabIndex >= 0 || element.isContentEditable) &&
    element.getAttribute("type") !== "hidden";

  return {
    focusField: (target) => {
      if (!isFieldPath(target)) return;
      // Content source maps name blocks by item id: find them where they are now.
      const path = blockPath(args.values(), target, "index");
      const root = path.split(/[.[]/)[0] ?? path;
      args.showField(root);
      void (async () => {
        await nextFrame();
        const form = args.form();
        if (!form) return;
        // Open the collapsed blocks on the way: `blocks[2]`, then `blocks[2].cta`, …
        const steps = [...path.matchAll(/[.[]/g)].map((match) => path.slice(0, match.index));
        for (const step of steps) {
          const toggle = form.querySelector(`[aria-controls="${CSS.escape(`${step}-body`)}"]`);
          if (toggle instanceof HTMLElement && toggle.getAttribute("aria-expanded") === "false") {
            toggle.click();
            await nextFrame();
          }
        }
        // The field, or the nearest enclosing one that's on the page.
        let found: Element | null = null;
        for (let candidate = path; candidate && !found; ) {
          found = find(form, candidate);
          const cut = Math.max(candidate.lastIndexOf("."), candidate.lastIndexOf("["));
          candidate = cut > 0 ? candidate.slice(0, cut) : "";
        }
        if (!found) return;
        const wrapper =
          found.closest("[data-slot='field']") ??
          found.closest("li") ??
          found.closest("fieldset") ??
          found;
        wrapper.scrollIntoView({ behavior: "smooth", block: "center" });
        // The control the field's label names, else its first input, else its first button
        // outside the field headings (whose comments and AI Assist buttons come first).
        const labelled = wrapper.querySelector("label[for]")?.getAttribute("for");
        const control = [
          found,
          labelled ? form.ownerDocument.getElementById(labelled) : null,
          wrapper.querySelector(
            "input:not([type=hidden]):not([tabindex='-1']), textarea:not([tabindex='-1']), [contenteditable='true'], [role=switch], [role=combobox]",
          ),
          ...wrapper.querySelectorAll("button, [tabindex='0']"),
        ].find(
          (element): element is HTMLElement =>
            focusable(element) && !element.closest("[data-field-heading]"),
        );
        control?.focus({ preventScroll: true });
        flash(wrapper);
      })();
    },
    applyBlockOp: (op) => {
      const field = args.model().fields.find((candidate) => candidate.apiId === op.field);
      if (op.entry !== args.entryId() || !field || field.type !== "component" || !field.list) {
        return;
      }
      if (!args.canEdit()) {
        toast(t("visualEditing.thisEntryCantBeEditedRight"));
        return;
      }
      const before = blockValuesOf(args.values()[field.apiId]);
      const next = [...before];
      const name = (apiId: string | undefined) =>
        (apiId && componentByApiId(args.snapshot(), apiId)?.displayName) ??
        t("visualEditing.block");
      let message: string;
      // The preview names the block it shows at that position; if the form has another block
      // there (edited meanwhile, or not saved yet), the position is stale.
      const at = op.kind === "move" ? op.from : op.index;
      if (op.kind !== "insert" && op.type && next[at]?.component !== op.type) {
        toast(t("visualEditing.thePreviewIsBehindTheEditor"), {
          description: t("visualEditing.waitForItToUpdateThen"),
        });
        return;
      }
      if (op.kind === "move") {
        const [moved] = next.splice(op.from, 1);
        if (!moved || op.to > next.length) return;
        next.splice(op.to, 0, moved);
        message = t("visualEditing.moved", {
          name: name(moved.component),
          value: op.to < op.from ? "up" : "down",
        });
      } else if (op.kind === "remove") {
        const [removed] = next.splice(op.index, 1);
        if (!removed) return;
        message = t("visualEditing.removed", { name: name(removed.component) });
      } else {
        const component = componentByApiId(args.snapshot(), op.component);
        const allowed = field.config?.allowedComponentIds ?? [];
        if (!component || !allowed.includes(component.id) || op.index > next.length) return;
        next.splice(op.index, 0, newBlock(args.snapshot(), component, initialData(component)));
        message = t("visualEditing.added", { displayName: component.displayName });
      }
      args.setValue(field.apiId, next);
      toast(message, {
        description: t("visualEditing.fromThePreview", { displayName: field.displayName }),
        action: { label: t("common.undo"), onAction: () => args.setValue(field.apiId, before) },
      });
      if (op.kind === "insert") {
        const path = `${field.apiId}[${op.index}]`;
        requestAnimationFrame(() => {
          const toggle = args
            .form()
            ?.querySelector(`[aria-controls="${CSS.escape(`${path}-body`)}"]`);
          if (toggle) flash(toggle.closest("li") ?? toggle);
        });
      }
    },
  };
}

/**
 * The bridge to one preview frame: answers the overlay's handshake with a session and what's
 * being edited, then passes its clicks and block operations on. Only messages from `frame()`'s
 * window and `origin()` count. Returns `highlight` (for the editor's focused field), `connected`
 * and `dispose`.
 */
export function createPreviewBridge(args: {
  frame: () => HTMLIFrameElement | undefined;
  origin: () => string | null;
  context: () => EditingContext;
  onFocus: (target: FocusRequest) => void;
  onBlock: (op: BlockOp) => void;
}) {
  let session: string | null = null;
  const [connected, setConnected] = createSignal(false);
  const post = (message: StudioMessage) => {
    const window = args.frame()?.contentWindow;
    const origin = args.origin();
    if (window && origin) window.postMessage(studioEnvelope(message), origin);
  };
  const onMessage = (event: MessageEvent) => {
    const frame = args.frame();
    if (!frame || event.source !== frame.contentWindow || event.origin !== args.origin()) return;
    const message = parsePreviewMessage(event.data);
    if (!message) return;
    if (message.type === "ready") {
      // Each page the frame loads starts a session of its own.
      session = crypto.randomUUID();
      setConnected(true);
      post({ type: "hello", session, context: args.context() });
      return;
    }
    if (message.session !== session) return;
    if (message.type === "focus") args.onFocus(message.target);
    else args.onBlock(message.op);
  };
  window.addEventListener("message", onMessage);
  return {
    connected,
    highlight: (target: FieldTarget | null) => {
      if (session) post({ type: "highlight", session, target });
    },
    dispose: () => window.removeEventListener("message", onMessage),
  };
}
