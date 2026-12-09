import { createSignal } from "solid-js";

/** Where a dragged row would land: above or below the row under the pointer, or inside it. */
export type TreeDropSide = "before" | "after" | "inside";

/** A row's drop indicator: a brand line above or below it, or a ring when dropping inside. */
const DROP_INDICATOR_CLASS: Record<TreeDropSide, string> = {
  before:
    "before:pointer-events-none before:absolute before:inset-x-2 before:-top-px before:z-10 before:h-0.5 before:rounded-full before:bg-brand",
  after:
    "after:pointer-events-none after:absolute after:inset-x-2 after:-bottom-px after:z-10 after:h-0.5 after:rounded-full after:bg-brand",
  inside: "bg-brand-soft ring-2 ring-brand/60 ring-inset",
};

/** What `createTreeDrag` gives the rows: their classes and drag props. */
export interface TreeDrag {
  rowClass: (id: string) => string;
  handle: (
    id: string,
    row: () => HTMLElement | undefined,
  ) => {
    draggable: "true";
    onDragStart: (event: DragEvent) => void;
    onDragEnd: () => void;
  };
  row: (id: string) => {
    onDragOver: (event: DragEvent) => void;
    onDrop: (event: DragEvent) => void;
  };
}

/**
 * Native HTML5 drag and drop for the rows of a tree (the pattern of `dragReorder.ts`, with a
 * third place to land): the top quarter of a row drops above it, the bottom quarter below it,
 * the middle inside it as its last child. `canDrop` rules out targets (the row itself and the
 * rows below it); nothing moves until `onDrop`.
 */
export function createTreeDrag(options: {
  canDrop: (source: string, target: string) => boolean;
  onDrop: (source: string, target: string, side: TreeDropSide) => void;
}): TreeDrag {
  const [dragging, setDragging] = createSignal<string | null>(null);
  const [target, setTarget] = createSignal<{ id: string; side: TreeDropSide } | null>(null);
  const end = () => {
    setDragging(null);
    setTarget(null);
  };

  return {
    /** Classes for a row while dragging: faded when it's the dragged one, or its drop place. */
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
    /** Props for a row: it accepts the drag and picks above, inside or below from the pointer. */
    row: (id: string) => ({
      onDragOver: (event: DragEvent) => {
        const source = dragging();
        if (source === null || !(event.currentTarget instanceof HTMLElement)) return;
        if (!options.canDrop(source, id)) {
          if (target()?.id === id) setTarget(null);
          return;
        }
        event.preventDefault();
        if (event.dataTransfer) event.dataTransfer.dropEffect = "move";
        const rect = event.currentTarget.getBoundingClientRect();
        const offset = (event.clientY - rect.top) / rect.height;
        const side: TreeDropSide = offset < 0.25 ? "before" : offset > 0.75 ? "after" : "inside";
        const current = target();
        if (current?.id !== id || current.side !== side) setTarget({ id, side });
      },
      onDrop: (event: DragEvent) => {
        const source = dragging();
        const current = target();
        end();
        if (source === null || current === null || current.id === source) return;
        event.preventDefault();
        options.onDrop(source, current.id, current.side);
      },
    }),
  };
}
