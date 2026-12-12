import { type AppSdk, connect, type JsonValue } from "@tessera-cms/app-sdk";
import "./style.css";

/**
 * What every page of the app does first: connect to the Studio, follow its theme, and keep the
 * frame as tall as the page. Outside the Studio it says so instead.
 */
export async function start(): Promise<AppSdk | null> {
  const root = document.documentElement;
  try {
    const sdk = await connect({ timeoutMs: 5000 });
    root.dataset.theme = sdk.theme();
    sdk.on("theme", ({ theme }) => {
      root.dataset.theme = theme;
    });
    const accent = sdk.config.accent;
    if (typeof accent === "string") root.dataset.accent = accent;
    sdk.autoResize();
    return sdk;
  } catch {
    mount(el("p", { class: "muted" }, "Open this page from the Tessera Studio."));
    return null;
  }
}

type Child = Node | string | null | false;

/** A small element builder: tag, attributes (and `on…` listeners), children. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | boolean | ((event: Event) => void)> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (typeof value === "function") element.addEventListener(name.slice(2), value);
    else if (value === true) element.setAttribute(name, "");
    else if (value !== false) element.setAttribute(name, value);
  }
  for (const child of children) if (child) element.append(child);
  return element;
}

/** Replaces the page's content. */
export function mount(...children: Child[]) {
  const app = document.getElementById("app");
  app?.replaceChildren(...children.filter((child): child is Node | string => Boolean(child)));
}

/** Every bit of text in a value: strings, and the text nodes of rich text. */
export function textOf(value: JsonValue): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(textOf);
  if (value && typeof value === "object") {
    if (value.type === "text" && typeof value.text === "string") return [value.text];
    return Object.values(value).flatMap(textOf);
  }
  return [];
}

export const words = (text: string) => text.split(/\s+/).filter(Boolean).length;
