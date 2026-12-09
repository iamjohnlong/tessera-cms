// Field location: a star rating for a number field. The value is the number of stars; choosing
// the current rating again clears it.
import { el, mount, start } from "./common";

const sdk = await start();
const field = sdk?.field;
if (sdk && !field) mount(el("p", { class: "muted" }, "Assign Hello Tessera to a number field."));
if (sdk && field) {
  const max = typeof sdk.config.maxStars === "number" ? sdk.config.maxStars : 5;
  const render = () => {
    const value = field.value();
    const rating = typeof value === "number" ? Math.round(value) : 0;
    const errors = field.errors();
    mount(
      el(
        "div",
        { class: "stars", role: "group", "aria-label": field.definition.displayName },
        ...Array.from({ length: max }, (_, index) =>
          el(
            "button",
            {
              type: "button",
              class: "star",
              "aria-label": `${index + 1} ${index === 0 ? "star" : "stars"}`,
              "aria-pressed": String(index < rating),
              disabled: field.disabled(),
              onclick: () => void field.setValue(index + 1 === rating ? null : index + 1),
            },
            "★",
          ),
        ),
        el(
          "span",
          { class: "muted", style: "margin-left:6px" },
          rating ? `${rating}/${max}` : "No rating",
        ),
      ),
      errors.length > 0 && el("p", { class: "error" }, errors.join(" ")),
    );
  };
  render();
  sdk.on("field.value", render);
  sdk.on("field.errors", render);
  sdk.on("field.disabled", render);
}
