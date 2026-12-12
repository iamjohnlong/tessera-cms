import { syncExtension } from "@convex-dev/prosemirror-sync/tiptap/core";
import { useQuery } from "@tanstack/solid-query";
import { convexQuery, useConvex, useConvexMutation } from "@tessera-cms/convex-solid";
import type { FieldDef } from "@tessera-cms/core";
import { type AnyExtension, type Editor, Extension, type JSONContent } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import { getVersion, sendableSteps } from "prosemirror-collab";
import { createEffect, createSignal, onCleanup, untrack } from "solid-js";
import type { CoEditing } from "~/components/entries/liveEditing";
import { t } from "~/i18n";
import { api } from "~/lib/convex";
import { toAppError } from "~/lib/errors";

/** How long editing must pause before the text is written into the draft. */
const SNAPSHOT_DELAY_MS = 1500;
/** How often a caret is re-sent while it stays put, and when others' count as gone. */
const CURSOR_HEARTBEAT_MS = 10_000;
const CURSOR_GONE_MS = 30_000;
/** Errors that mean the document was replaced (the session query reopens the new one). */
const REPLACED: Record<string, true> = { NOT_FOUND: true, CONFLICT: true };

/** Caret colours, picked from the person's name like their avatar. */
const CARET_COLORS = ["#6366f1", "#059669", "#d97706", "#e11d48", "#0284c7", "#7c3aed"];

interface RemoteCursor {
  session: string;
  username: string | null;
  from: number;
  to: number;
}

const cursorsKey = new PluginKey<DecorationSet>("tesseraRemoteCursors");

/** Others' carets and selections, coloured and named; set with a `cursorsKey` meta. */
const RemoteCursors = Extension.create({
  name: "tesseraRemoteCursors",
  addProseMirrorPlugins() {
    return [
      new Plugin<DecorationSet>({
        key: cursorsKey,
        state: {
          init: () => DecorationSet.empty,
          apply: (tr, set) => {
            const cursors: RemoteCursor[] | undefined = tr.getMeta(cursorsKey);
            if (!cursors) return set.map(tr.mapping, tr.doc);
            const size = tr.doc.content.size;
            return DecorationSet.create(
              tr.doc,
              cursors.flatMap((cursor) => {
                const name = cursor.username ?? t("common.someone");
                let hash = 0;
                for (const char of name) hash = (hash * 31 + char.charCodeAt(0)) | 0;
                const color = CARET_COLORS[Math.abs(hash) % CARET_COLORS.length] ?? "#6366f1";
                // Positions are from the other person's copy; clamped, as it may be a step ahead.
                const from = Math.min(Math.max(Math.min(cursor.from, cursor.to), 0), size);
                const to = Math.min(Math.max(Math.max(cursor.from, cursor.to), 0), size);
                const caret = Decoration.widget(
                  to,
                  () => {
                    // Styled inline: a 2px bar in the person's colour, their name above it.
                    const element = document.createElement("span");
                    element.setAttribute("aria-hidden", "true");
                    element.style.cssText = `position:relative;margin:0 -1px;border-left:2px solid ${color};pointer-events:none`;
                    const label = document.createElement("span");
                    label.style.cssText = `position:absolute;bottom:100%;left:-2px;padding:1px 5px;border-radius:4px 4px 4px 0;background:${color};color:#fff;font:500 11px/1.4 ui-sans-serif,system-ui,sans-serif;white-space:nowrap;user-select:none`;
                    label.textContent = name;
                    element.append(label);
                    return element;
                  },
                  { key: `${cursor.session}:${name}`, side: 1 },
                );
                return from === to
                  ? [caret]
                  : [Decoration.inline(from, to, { style: `background-color: ${color}33` }), caret];
              }),
            );
          },
        },
        props: { decorations: (state) => cursorsKey.getState(state) },
      }),
    ];
  },
});

/**
 * Co-edits a top-level rich text field of a saved entry: opens the field's sync document
 * (convex/coEditing.ts), hands `mount` its content and the extensions that sync it, shares
 * carets, and writes the text into the draft when asked (`coEdit.register`). When the document
 * is replaced (the draft was changed outside the editor), it mounts the new one and calls
 * `onReset`. Renders nothing; put it inside `<Loading>`.
 */
export function RichTextSync(props: {
  coEdit: CoEditing;
  field: FieldDef;
  editor: () => Editor | undefined;
  mount: (content: JSONContent, extensions: AnyExtension[]) => void;
  onReset: () => void;
}) {
  const convex = useConvex();
  const open = useConvexMutation(api.coEditing.open);
  const save = useConvexMutation(api.coEditing.save);
  const sendCursor = useConvexMutation(api.coEditing.cursor);
  const leave = useConvexMutation(api.coEditing.leave);
  const caretSession = crypto.randomUUID();
  const session = useQuery(() => {
    const entryId = props.coEdit.entryId();
    return convexQuery(
      api.coEditing.session,
      entryId ? { entryId, locale: props.coEdit.locale(), fieldApiId: props.field.apiId } : "skip",
    );
  });
  const [docId, setDocId] = createSignal<string | null>(null);
  // The session state an `open` was sent for, so each is opened once.
  let opened: string | null = null;
  // The session as last loaded: the document to edit, and the version the draft holds.
  let latest: { docId: string; writtenVersion: number } | null = null;
  // The document last asked for; the editor mounts it once its snapshot arrives.
  let requested: string | null = null;

  const reportSyncError = (error: Error) => {
    const appError = toAppError(error);
    // A replaced document, or steps lost while closing: nothing to show.
    if (REPLACED[appError.code] || appError.code === "UNKNOWN") return;
    props.coEdit.onError(error);
  };

  /** Writes the text into the draft once this editor's steps are confirmed. */
  const writeBack = async (editor: Editor, id: string, wait: boolean) => {
    for (let tries = 0; wait && tries < 50 && sendableSteps(editor.state); tries++) {
      // The Studio's lib is ES2023, which has no Promise.withResolvers.
      await new Promise<void>((resolve) => window.setTimeout(resolve, 100));
    }
    if (sendableSteps(editor.state)) {
      if (wait) throw new Error(`${props.field.displayName} is still syncing; try again`);
      return;
    }
    const version = getVersion(editor.state);
    if (version <= (latest?.writtenVersion ?? 0)) return;
    await save({ docId: id, version, content: JSON.stringify(editor.state.doc.toJSON()) });
  };

  onCleanup(
    props.coEdit.register(
      untrack(() => props.field.apiId),
      {
        flush: async () => {
          const editor = props.editor();
          const id = docId();
          if (editor && id && !editor.isDestroyed) await writeBack(editor, id, true);
        },
      },
    ),
  );

  createEffect(
    // A fresh copy each update: the query's store keeps its objects as the data changes.
    () =>
      session.isSuccess && session.dataUpdatedAt
        ? { data: session.data ? { ...session.data } : null }
        : undefined,
    (update) => {
      const entryId = props.coEdit.entryId();
      if (update === undefined || !entryId) return;
      const { data } = update;
      latest = data;
      if (!data?.inSync) {
        // No document yet, or the draft was changed outside the editor: (re)open it from the draft.
        const state = data ? `${data.docId}:stale` : "new";
        if (opened === state) return;
        opened = state;
        void open({
          entryId,
          locale: props.coEdit.locale(),
          fieldApiId: props.field.apiId,
        }).catch(props.coEdit.onError);
        return;
      }
      // A plain variable, not the signal: a signal read right after its write is still the old value.
      if (data.docId === requested) return;
      const id = data.docId;
      const replacing = requested !== null;
      requested = id;
      void convex.query(api.richTextSync.getSnapshot, { id }).then((snapshot) => {
        if (snapshot.content === null || latest?.docId !== id || requested !== id) return;
        const content: JSONContent = JSON.parse(snapshot.content);
        let lastSent = 0;
        let pending: number | undefined;
        let heartbeat: number | undefined;
        const share = (editor: Editor) => {
          window.clearTimeout(pending);
          pending = window.setTimeout(
            () => {
              lastSent = Date.now();
              const { from, to } = editor.state.selection;
              void sendCursor({ docId: id, session: caretSession, from, to }).catch(() => {});
            },
            Math.max(0, 200 - (Date.now() - lastSent)),
          );
        };
        const caret = Extension.create({
          name: "tesseraCaret",
          onFocus() {
            share(this.editor);
            window.clearInterval(heartbeat);
            heartbeat = window.setInterval(() => share(this.editor), CURSOR_HEARTBEAT_MS);
          },
          onSelectionUpdate() {
            if (this.editor.isFocused) share(this.editor);
          },
          onBlur() {
            window.clearTimeout(pending);
            window.clearInterval(heartbeat);
            void leave({ session: caretSession }).catch(() => {});
          },
          onDestroy() {
            window.clearTimeout(pending);
            window.clearInterval(heartbeat);
            void leave({ session: caretSession }).catch(() => {});
            // The text as this editor last confirmed it, in case its snapshot hadn't gone yet.
            void writeBack(this.editor, id, false).catch(() => {});
          },
        });
        setDocId(id);
        props.mount(content, [
          syncExtension(
            convex,
            id,
            api.richTextSync,
            { initialContent: content, initialVersion: snapshot.version },
            { snapshotDebounceMs: SNAPSHOT_DELAY_MS, onSyncError: reportSyncError },
          ),
          RemoteCursors,
          caret,
        ]);
        if (replacing) props.onReset();
        // Someone's last edits may not have reached the draft (their tab closed first).
        window.setTimeout(() => {
          const editor = props.editor();
          if (editor && !editor.isDestroyed && docId() === id) {
            void writeBack(editor, id, false).catch(reportSyncError);
          }
        }, 2 * SNAPSHOT_DELAY_MS);
      }, reportSyncError);
    },
  );

  // Others' carets, until they go quiet.
  const cursors = useQuery(() => {
    const id = docId();
    return convexQuery(api.coEditing.cursors, id ? { docId: id } : "skip");
  });
  const [now, setNow] = createSignal(Date.now());
  const ticker = window.setInterval(() => setNow(Date.now()), CURSOR_HEARTBEAT_MS);
  onCleanup(() => window.clearInterval(ticker));
  createEffect(
    () => ({
      rows:
        cursors.isSuccess && cursors.dataUpdatedAt ? cursors.data.map((row) => ({ ...row })) : [],
      editor: props.editor(),
      at: now(),
    }),
    ({ rows, editor, at }) => {
      if (!editor || editor.isDestroyed) return;
      const live = rows.filter((row) => row.lastSeen > at - CURSOR_GONE_MS);
      editor.view.dispatch(editor.state.tr.setMeta(cursorsKey, live));
    },
  );
  return null;
}
