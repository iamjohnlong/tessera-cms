import { PREVIEW_COOKIE, type SourceMark, sourceAttributes } from "#shared/site";

/**
 * The visit's preview token, or null on the published site. The cookie is httpOnly: the server
 * reads it while rendering and passes it on in the page's state, for live updates.
 */
export const usePreview = () =>
  useState<string | null>("tessera-preview", () =>
    import.meta.server ? (useCookie(PREVIEW_COOKIE).value ?? null) : null,
  );

/** `data-tessera-*` attributes for click-to-edit, in preview mode only. */
export function useSource(): (mark: SourceMark) => Record<string, string> {
  const preview = usePreview();
  return (mark) => sourceAttributes(preview.value !== null, mark);
}
