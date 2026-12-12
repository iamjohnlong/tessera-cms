"use client";

import { enableVisualEditing } from "@tessera-cms/visual-editing";
import { useEffect } from "react";

/**
 * Visual editing (docs/VISUAL-EDITING.md), mounted in preview mode only: the overlay outlines
 * content on hover and links it to the Studio; inside the Studio's preview, a click focuses the
 * field.
 */
export function VisualEditing() {
  useEffect(() => {
    const overlay = enableVisualEditing();
    return () => overlay.disable();
  }, []);
  return null;
}
