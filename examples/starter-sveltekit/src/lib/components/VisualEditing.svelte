<script lang="ts">
/**
 * Visual editing (docs/VISUAL-EDITING.md), mounted in preview mode only: the overlay outlines
 * content on hover and links it to the Studio; inside the Studio's preview, a click focuses
 * the field.
 */
import { enableVisualEditing } from "@tessera-cms/visual-editing";

$effect(() => {
  const overlay = enableVisualEditing();
  return () => overlay.disable();
});
</script>
