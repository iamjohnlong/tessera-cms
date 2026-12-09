// Bulk action: the selected entries, each a link that opens it in the Studio.
import { el, mount, start } from "./common";

const sdk = await start();
const selection = sdk?.selection;
if (sdk && selection) {
  mount(
    el(
      "div",
      { class: "stack" },
      el(
        "p",
        {},
        `${selection.entryIds.length} ${selection.modelApiId} ${selection.entryIds.length === 1 ? "entry" : "entries"} selected.`,
      ),
      el(
        "ul",
        {},
        ...selection.entryIds.map((entryId) =>
          el(
            "li",
            {},
            el(
              "button",
              {
                type: "button",
                class: "btn",
                onclick: async () => {
                  // Closing the dialog removes this frame, so navigate first.
                  await sdk.navigate({ to: "entry", modelApiId: selection.modelApiId, entryId });
                  await sdk.dialog.close();
                },
              },
              `Open ${entryId}`,
            ),
          ),
        ),
      ),
    ),
  );
}
