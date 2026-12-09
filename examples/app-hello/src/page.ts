// Page and dashboard locations: the environment's models, read from the Management API with the
// app's session token (`sdk.api.fetch`). `?view=widget` is the compact dashboard card.
import { el, mount, start } from "./common";

interface Schema {
  snapshot: { models: { apiId: string; displayName: string; kind: string; fields: unknown[] }[] };
}

const sdk = await start();
if (sdk) {
  const compact = new URLSearchParams(location.search).get("view") === "widget";
  mount(el("p", { class: "muted" }, "Loading the schema…"));
  try {
    const response = await sdk.api.fetch("/management/v1/schema");
    if (!response.ok) throw new Error(`The API answered ${response.status}`);
    const { snapshot } = (await response.json()) as Schema;
    const models = snapshot.models.filter((model) => model.kind !== "component");
    const components = snapshot.models.length - models.length;
    const fields = snapshot.models.reduce((total, model) => total + model.fields.length, 0);
    if (compact) {
      mount(
        el(
          "dl",
          { class: "stats" },
          el("div", {}, el("dt", {}, "Models"), el("dd", {}, String(models.length))),
          el("div", {}, el("dt", {}, "Components"), el("dd", {}, String(components))),
          el("div", {}, el("dt", {}, "Fields"), el("dd", {}, String(fields))),
        ),
      );
    } else {
      mount(
        el(
          "div",
          { class: "stack" },
          el(
            "p",
            { class: "muted" },
            `${sdk.context.project.name} · ${sdk.context.environment.apiId} · scopes: ${sdk.context.scopes.join(", ")}`,
          ),
          el(
            "table",
            {},
            el(
              "thead",
              {},
              el("tr", {}, el("th", {}, "Model"), el("th", {}, "Kind"), el("th", {}, "Fields")),
            ),
            el(
              "tbody",
              {},
              ...snapshot.models.map((model) =>
                el(
                  "tr",
                  {},
                  el(
                    "td",
                    {},
                    model.kind === "component"
                      ? model.displayName
                      : el(
                          "button",
                          {
                            type: "button",
                            class: "btn",
                            onclick: () =>
                              void sdk.navigate({ to: "model", modelApiId: model.apiId }),
                          },
                          model.displayName,
                        ),
                  ),
                  el("td", { class: "muted" }, model.kind),
                  el("td", {}, String(model.fields.length)),
                ),
              ),
            ),
          ),
        ),
      );
    }
  } catch (error) {
    mount(el("p", { class: "error" }, error instanceof Error ? error.message : String(error)));
  }
}
