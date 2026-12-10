/**
 * Solid rich text rendering (docs/RICH-TEXT.md): `<RichText content={post().body} />` renders
 * a rich text field as queried (`json`, with `references`, `assets` and `components` when the
 * field embeds them) in a `div`, each part overridable and following `content` as it changes
 * (live queries):
 *
 * ```tsx
 * <RichText
 *   class="prose"
 *   content={post().body}
 *   renderers={{ components: { Callout: (props) => <aside>{props.item.title}</aside> } }}
 * />
 * ```
 *
 * Built for Solid 2 (`solid-js` and `@solidjs/web` are optional peer dependencies); it renders
 * on the server and in the browser.
 */
import { Dynamic, type JSX } from "@solidjs/web";
import { type Component, createComponent } from "solid-js";
import {
  type RichTextAssetData,
  type RichTextComponentData,
  type RichTextContent,
  type RichTextRenderers,
  renderRichText,
} from "./richTextRender";

export type {
  AssetProps,
  ComponentProps,
  EntryProps,
  MarkProps,
  NodeProps,
  RichTextAssetData,
  RichTextComponentData,
  RichTextContent,
} from "./richTextRender";

/** Renderers for the Solid `RichText`: components by node, mark and embed. */
export type SolidRichTextRenderers<
  TEntry = { id: string },
  TAsset = RichTextAssetData,
  TComponent extends RichTextComponentData = RichTextComponentData,
> = RichTextRenderers<JSX.Element, TEntry, TAsset, TComponent>;

/** A rich text field's blocks in a `div` (`class` styles it). */
export function RichText<
  TEntry extends { id: string },
  TAsset extends RichTextAssetData,
  TComponent extends RichTextComponentData,
>(props: {
  content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
  renderers?: SolidRichTextRenderers<TEntry, TAsset, TComponent>;
  class?: string;
}): JSX.Element {
  return createComponent(Dynamic, {
    component: "div",
    get class() {
      return props.class;
    },
    // Read in the element's reactive scope: the blocks follow `content` as it changes.
    get children() {
      return renderRichText<JSX.Element>(props.content, props.renderers ?? {}, {
        element: (tag, attrs, children) => {
          const defined: Record<string, string | number> = {};
          for (const [name, value] of Object.entries(attrs)) {
            if (value !== undefined) defined[name] = value;
          }
          return createComponent(Dynamic, {
            component: tag,
            ...defined,
            ...(children.length > 0 ? { children } : {}),
          });
        },
        // The walk passes each renderer the props of its kind (richTextRender.ts).
        component: (render, rendererProps) =>
          createComponent(render as unknown as Component<object>, rendererProps),
        text: (text) => text,
      });
    },
  });
}
