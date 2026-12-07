import { createSignal } from "solid-js";

/** Where a dragged row would land relative to the row under the pointer. */
type DropSide = "before" | "after";

/** A row's drop indicator: a brand line above or below it. Rows must be `relative`. */
const DROP_INDICATOR_CLASS: Record<DropSide, string> = {
  before:
    "before:pointer-events-none before:absolute before:inset-x-2 before:-top-px before:z-10 before:h-0.5 before:rounded-full before:bg-brand",
  after:
    "after:pointer-events-none after:absolute after:inset-x-2 after:-bottom-px after:z-10 after:h-0.5 after:rounded-full after:bg-brand",
};

/**
 * Native HTML5 drag and drop for a list of rows with ids: rows are dragged by a handle and
 * dropped above or below another row. Nothing moves while dragging; a drop that changes the
 * order calls `onReorder` with the new id order. Keyboard users need a separate path.
 */
export function createDragReorder(options: {
  ids: () => string[];
  onReorder: (ids: string[]) => void;
}) {
  const [dragging, setDragging] = createSignal<string | null>(null);
  const [target, setTarget] = createSignal<{ id: string; side: DropSide } | null>(null);
  const end = () => {
    setDragging(null);
    setTarget(null);
  };

  return {
    /** Classes for a row while dragging: faded when it's the dragged one, or its drop line. */
    rowClass: (id: string): string => {
      if (dragging() === id) return "opacity-40";
      const current = target();
      return current?.id === id && dragging() !== null ? DROP_INDICATOR_CLASS[current.side] : "";
    },
    handle: (id: string, row: () => HTMLElement | undefined) => ({
      draggable: "true" as const,
      onDragStart: (event: DragEvent) => {
        setDragging(id);
        if (!event.dataTransfer) return;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", id);
        const element = row();
        if (element) event.dataTransfer.setDragImage(element, 16, element.offsetHeight / 2);
      },
      onDragEnd: end,
    }),
    /** Props for a row: it accepts the drag and decides above or below from the pointer. */
    row: (id: string) => ({
      onDragOver: (event: DragEvent) => {
        if (dragging() === null || !(event.currentTarget instanceof HTMLElement)) return;
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const rect = event.currentTarget.getBoundingClientRect();
        const side: DropSide = event.clientY > rect.top + rect.height / 2 ? "after" : "before";
        const current = target();
        if (current?.id !== id || current.side !== side) setTarget({ id, side });
      },
      onDrop: (event: DragEvent) => {
        const source = dragging();
        const current = target();
        end();
        if (source === null || current === null) return;
        event.preventDefault();
        const before = options.ids();
        const next = before.filter((candidate) => candidate !== source);
        const at = next.indexOf(current.id);
        if (at === -1) return;
        next.splice(current.side === "after" ? at + 1 : at, 0, source);
        if (next.some((candidate, index) => candidate !== before[index])) options.onReorder(next);
      },
    }),
  };
}
