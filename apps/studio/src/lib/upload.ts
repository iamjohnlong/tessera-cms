import { useConvexMutation } from "@tessera/convex-solid";
import { api, type Id } from "./convex";

/** Width of the blurred preview stored with an image. */
const PREVIEW_WIDTH = 16;

/**
 * A tiny WebP preview and the average color of an image file, drawn in the browser. Undefined
 * for files the browser can't decode (or that aren't images).
 */
async function imagePreview(file: File): Promise<{ lqip?: string; dominantColor?: string }> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return {};
  try {
    const bitmap = await createImageBitmap(file);
    const width = PREVIEW_WIDTH;
    const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d");
    if (!context) return {};
    context.drawImage(bitmap, 0, 0, width, height);
    const lqip = canvas.toDataURL("image/webp", 0.5);
    // Averaging the preview's pixels gives the dominant tone well enough for a placeholder.
    const pixels = context.getImageData(0, 0, width, height).data;
    let red = 0;
    let green = 0;
    let blue = 0;
    for (let i = 0; i < pixels.length; i += 4) {
      red += pixels[i] ?? 0;
      green += pixels[i + 1] ?? 0;
      blue += pixels[i + 2] ?? 0;
    }
    const count = pixels.length / 4;
    const hex = [red, green, blue]
      .map((sum) =>
        Math.round(sum / count)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
    bitmap.close();
    return { ...(lqip.length <= 4096 ? { lqip } : {}), dominantColor: `#${hex}` };
  } catch {
    return {};
  }
}

export interface UploadResult {
  file: File;
  assetId: Id<"assets">;
  duplicate: boolean;
}

/**
 * Uploads files to an environment's asset library: each file goes to its own upload URL, then
 * becomes an asset with a preview and dominant color computed here. Files already in the
 * library come back as the existing asset (`duplicate`).
 */
export function useUploader() {
  const generateUploadUrl = useConvexMutation(api.assets.generateUploadUrl);
  const create = useConvexMutation(api.assets.create);

  return async (environmentId: Id<"environments">, files: readonly File[]) => {
    const results: UploadResult[] = [];
    for (const file of files) {
      const [uploadUrl, preview] = await Promise.all([
        generateUploadUrl({ environmentId }),
        imagePreview(file),
      ]);
      const response = await fetch(uploadUrl, {
        method: "POST",
        headers: { "Content-Type": file.type || "application/octet-stream" },
        body: file,
      });
      if (!response.ok) throw new Error(`Uploading ${file.name} failed (${response.status})`);
      const { storageId }: { storageId: Id<"_storage"> } = await response.json();
      const result = await create({ environmentId, storageId, fileName: file.name, ...preview });
      results.push({ file, ...result });
    }
    return results;
  };
}
