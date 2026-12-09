// Table-cell location: the rating as stars in content lists (read-only).
import { el, mount, start } from "./common";

const sdk = await start();
if (sdk?.field) {
  const field = sdk.field;
  const max = typeof sdk.config.maxStars === "number" ? sdk.config.maxStars : 5;
  const render = () => {
    const value = field.value();
    const rating = typeof value === "number" ? Math.round(value) : 0;
    mount(
      rating
        ? el("span", { class: "cell", title: `${rating} of ${max}` }, "★".repeat(rating))
        : el("span", { class: "muted" }, "—"),
    );
  };
  render();
  sdk.on("field.value", render);
}
