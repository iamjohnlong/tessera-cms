import type { JSX } from "@solidjs/web";
import { Show } from "solid-js";
import { studioTheme } from "~/lib/branding";

/** The theme's logo (docs/THEMING.md) at `class` size, or `children` when there is none. */
export function BrandLogo(props: { class: string; children: JSX.Element }) {
  return (
    <Show when={studioTheme().logoUrl} fallback={props.children}>
      {(url) => (
        <img src={url()} alt="" class={`shrink-0 rounded-lg object-contain ${props.class}`} />
      )}
    </Show>
  );
}
