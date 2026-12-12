import {
  renderRichText
} from "./chunk-ZM6P2RC5.js";

// src/solid.ts
import { Dynamic } from "@solidjs/web";
import { createComponent } from "solid-js";
function RichText(props) {
  return createComponent(Dynamic, {
    component: "div",
    get class() {
      return props.class;
    },
    // Read in the element's reactive scope: the blocks follow `content` as it changes.
    get children() {
      return renderRichText(props.content, props.renderers ?? {}, {
        element: (tag, attrs, children) => {
          const defined = {};
          for (const [name, value] of Object.entries(attrs)) {
            if (value !== void 0) defined[name] = value;
          }
          return createComponent(Dynamic, {
            component: tag,
            ...defined,
            ...children.length > 0 ? { children } : {}
          });
        },
        // The walk passes each renderer the props of its kind (richTextRender.ts).
        component: (render, rendererProps) => createComponent(render, rendererProps),
        text: (text) => text
      });
    }
  });
}
export {
  RichText
};
