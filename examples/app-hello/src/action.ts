// Entry action: text tools in a dialog. Pick a text field, preview a transform, apply it; the
// editor saves the draft as if it was typed.
import { el, mount, start } from "./common";

const TRANSFORMS: Record<string, (text: string) => string> = {
  "Title Case": (text) => text.toLowerCase().replace(/\b\p{L}/gu, (letter) => letter.toUpperCase()),
  UPPERCASE: (text) => text.toUpperCase(),
  "Trim spaces": (text) => text.replace(/\s+/g, " ").trim(),
  Slugify: (text) =>
    text
      .normalize("NFKD")
      .replace(/\p{M}/gu, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, ""),
};

const sdk = await start();
const entry = sdk?.entry;
if (sdk && entry) {
  const data = await entry.getData();
  const fields = Object.entries(data).filter(
    (pair): pair is [string, string] => typeof pair[1] === "string" && pair[1].length > 0,
  );
  let chosen = fields[0]?.[0] ?? "";
  let transform = "Title Case";
  const render = () => {
    const source = fields.find(([apiId]) => apiId === chosen)?.[1] ?? "";
    const result = TRANSFORMS[transform]?.(source) ?? source;
    if (fields.length === 0) {
      mount(el("p", { class: "muted" }, "This entry has no text to change yet."));
      return;
    }
    const select = el(
      "select",
      {},
      ...fields.map(([apiId]) => el("option", { value: apiId, selected: apiId === chosen }, apiId)),
    );
    select.addEventListener("change", () => {
      chosen = select.value;
      render();
    });
    mount(
      el(
        "div",
        { class: "stack" },
        el("label", { class: "row" }, "Field", select),
        el(
          "div",
          { class: "row", role: "group", "aria-label": "Transform" },
          ...Object.keys(TRANSFORMS).map((name) =>
            el(
              "button",
              {
                type: "button",
                class: "btn",
                "aria-pressed": String(name === transform),
                onclick: () => {
                  transform = name;
                  render();
                },
              },
              name,
            ),
          ),
        ),
        el("pre", { class: "preview", "aria-label": "Preview" }, result),
        el(
          "div",
          { class: "row", style: "justify-content:flex-end" },
          el(
            "button",
            { type: "button", class: "btn", onclick: () => void sdk.dialog.close() },
            "Cancel",
          ),
          el(
            "button",
            {
              type: "button",
              class: "btn primary",
              onclick: async () => {
                try {
                  await entry.setField(chosen, result);
                  await sdk.toast(`${transform} applied to ${chosen}`, { tone: "success" });
                  await sdk.dialog.close({ field: chosen, transform });
                } catch (error) {
                  await sdk.toast("Couldn't change the field", {
                    tone: "error",
                    description: error instanceof Error ? error.message : String(error),
                  });
                }
              },
            },
            "Apply",
          ),
        ),
      ),
    );
  };
  render();
}
