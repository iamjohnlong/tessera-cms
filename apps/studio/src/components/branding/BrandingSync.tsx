import { useQuery } from "@tanstack/solid-query";
import { useLocation } from "@tanstack/solid-router";
import { convexQuery } from "@tessera-cms/convex-solid";
import { createEffect, createSignal, onSettled, Show } from "solid-js";
import { applyTheme, setStudioTheme, themePreview } from "~/lib/branding";
import { api } from "~/lib/convex";

/**
 * Keeps the document's theme (accent, favicon, title) in step with the install's, or the open
 * project's, Studio theme (docs/THEMING.md). Renders nothing; runs in the browser only.
 */
export function BrandingSync() {
  const [mounted, setMounted] = createSignal(false);
  onSettled(() => {
    setMounted(true);
  });
  return (
    <Show when={mounted()}>
      <ApplyTheme />
    </Show>
  );
}

function ApplyTheme() {
  const location = useLocation();
  const slug = () => {
    const match = /^\/projects\/([^/]+)/.exec(location().pathname);
    return match?.[1] ? decodeURIComponent(match[1]) : undefined;
  };
  const current = useQuery(() =>
    convexQuery(api.branding.current, slug() ? { projectSlug: slug() } : {}),
  );
  createEffect(
    () => {
      // Read every field: query data updates in place, so tracking the object alone misses
      // changes such as a reset.
      const { productName, accentColor, logoUrl, faviconUrl } = current.data;
      return {
        fetched: { productName, accentColor, logoUrl, faviconUrl },
        preview: themePreview(),
        slug: slug(),
      };
    },
    ({ fetched, preview, slug }) => {
      setStudioTheme(fetched);
      applyTheme({ ...fetched, ...(preview ?? {}) }, preview ? null : slug ? `p:${slug}` : "i");
    },
  );
  return null;
}
