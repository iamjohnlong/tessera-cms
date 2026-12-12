import {
  renderRichText
} from "./chunk-ZM6P2RC5.js";

// src/react.ts
import { createElement } from "react";
var REACT_NAMES = {
  class: "className",
  colspan: "colSpan",
  rowspan: "rowSpan",
  srcset: "srcSet"
};
function RichText(props) {
  const blocks = renderRichText(props.content, props.renderers ?? {}, {
    element: (tag, attrs, children, key) => {
      const named = { key };
      for (const [name, value] of Object.entries(attrs)) {
        if (value !== void 0) named[REACT_NAMES[name] ?? name] = value;
      }
      return createElement(tag, named, ...children);
    },
    // The walk passes each renderer the props of its kind (richTextRender.ts).
    component: (render, rendererProps, key) => createElement(render, { ...rendererProps, key }),
    text: (text) => text
  });
  return createElement("div", { className: props.className }, ...blocks);
}
export {
  RichText
};
