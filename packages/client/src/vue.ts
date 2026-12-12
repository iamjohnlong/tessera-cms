/**
 * Vue rich text rendering (docs/RICH-TEXT.md): `<RichText :content="post.body" />` renders a
 * rich text field as queried (`json`, with `references`, `assets` and `components` when the
 * field embeds them) in a `div`, each part overridable with a component (an SFC, or a function
 * returning vnodes) that gets the part's props:
 *
 * ```vue
 * <RichText class="prose" :content="post.body" :renderers="{ components: { Callout } }" />
 * ```
 *
 * Vue 3.3+ is an optional peer dependency of `@tessera-cms/client`; it renders on the server and in
 * the browser.
 */
import { type DefineComponent, defineComponent, h, type VNodeChild } from "vue";
import {
  type AssetProps,
  type ComponentProps,
  type EntryProps,
  type MarkProps,
  type NodeProps,
  type RichTextAssetData,
  type RichTextComponentData,
  type RichTextContent,
  renderRichText,
  type WalkRenderers,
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

/**
 * A renderer: a function of the part's props, or a component (an SFC) that declares the ones
 * it takes. Components are constructors to TypeScript, so a function's props stay inferred.
 */
// biome-ignore lint/suspicious/noExplicitAny: any SFC, whatever its props and emits
export type VueRenderer<TProps> = ((props: TProps) => VNodeChild) | (new (...args: any[]) => any);

/** Renderers for the Vue `RichText`: components by node, mark and embed. */
export interface VueRichTextRenderers<
  TEntry = { id: string },
  TAsset = RichTextAssetData,
  TComponent extends RichTextComponentData = RichTextComponentData,
> {
  nodes?: Partial<Record<string, VueRenderer<NodeProps<VNodeChild>>>>;
  marks?: Partial<Record<string, VueRenderer<MarkProps<VNodeChild>>>>;
  entry?: VueRenderer<EntryProps<TEntry>>;
  asset?: VueRenderer<AssetProps<TAsset>>;
  components?: {
    [K in TComponent["__typename"]]?: VueRenderer<
      ComponentProps<Extract<TComponent, { __typename: K }>>
    >;
  };
  component?: VueRenderer<ComponentProps<TComponent>>;
}

/**
 * The props a renderer takes. A function gets them all; an SFC only those it declares, since
 * Vue would put the others on its root element as attributes.
 */
function declaredProps(render: unknown, props: object): object {
  if (typeof render !== "object" || render === null || !("props" in render)) return props;
  const names = Array.isArray(render.props) ? render.props : Object.keys(render.props ?? {});
  return Object.fromEntries(Object.entries(props).filter(([name]) => names.includes(name)));
}

/** A rich text field's blocks in a `div` (`class` styles it). */
export const RichText = defineComponent(
  <
    TEntry extends { id: string },
    TAsset extends RichTextAssetData,
    TComponent extends RichTextComponentData,
  >(props: {
    content: RichTextContent<TEntry, TAsset, TComponent> | null | undefined;
    renderers?: VueRichTextRenderers<TEntry, TAsset, TComponent>;
  }) =>
    () =>
      h(
        "div",
        renderRichText<VNodeChild>(
          props.content,
          // The walk only looks renderers up; `component` below gives each its props.
          (props.renderers ?? {}) as unknown as WalkRenderers,
          {
            element: (tag, attrs, children, key) => h(tag, { ...attrs, key }, children),
            component: (render, rendererProps, key) =>
              h(render as unknown as DefineComponent, {
                ...declaredProps(render, rendererProps),
                key,
              }),
            text: (text) => text,
          },
        ),
      ),
  { name: "RichText", props: ["content", "renderers"] },
);
