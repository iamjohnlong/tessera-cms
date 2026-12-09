import { useSearch } from "@tanstack/solid-router";

/** Where a part of the page comes from; see docs/VISUAL-EDITING.md. */
export interface SourceMark {
  /** The entry, on the element holding its fields (or any ancestor of them). */
  entry?: string;
  /** The entry's model apiId, beside `entry`. */
  model?: string;
  /** A field that isn't text (an image, a URL list): its path, e.g. `coverImage`. */
  field?: string;
  /** A block of a block list: `blocks[2]`. */
  block?: string;
  /** The block's component apiId (its `__typename`), for the preview's block controls. */
  blockType?: string;
}

/**
 * `data-tessera-*` attributes for click-to-edit, in preview mode only: text carries its source
 * in stega, and these mark what stega can't (images, blocks). The published site has neither.
 */
export function useSourceAttributes(): (mark: SourceMark) => Record<string, string> {
  const search = useSearch({ strict: false });
  return (mark) => {
    if (!search().preview) return {};
    const attributes: Record<string, string> = {};
    if (mark.entry) attributes["data-tessera-entry"] = mark.entry;
    if (mark.model) attributes["data-tessera-model"] = mark.model;
    if (mark.field) attributes["data-tessera-field"] = mark.field;
    if (mark.block) attributes["data-tessera-block"] = mark.block;
    if (mark.blockType) attributes["data-tessera-block-type"] = mark.blockType;
    return attributes;
  };
}
