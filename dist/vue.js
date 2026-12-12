import {
  renderRichText
} from "./chunk-ZM6P2RC5.js";

// src/vue.ts
import { defineComponent, h } from "vue";
function declaredProps(render, props) {
  if (typeof render !== "object" || render === null || !("props" in render)) return props;
  const names = Array.isArray(render.props) ? render.props : Object.keys(render.props ?? {});
  return Object.fromEntries(Object.entries(props).filter(([name]) => names.includes(name)));
}
var RichText = defineComponent(
  (props) => () => h(
    "div",
    renderRichText(
      props.content,
      // The walk only looks renderers up; `component` below gives each its props.
      props.renderers ?? {},
      {
        element: (tag, attrs, children, key) => h(tag, { ...attrs, key }, children),
        component: (render, rendererProps, key) => h(render, {
          ...declaredProps(render, rendererProps),
          key
        }),
        text: (text) => text
      }
    )
  ),
  { name: "RichText", props: ["content", "renderers"] }
);
export {
  RichText
};
