import { useConvexMutation } from "@tessera/convex-solid";
import { api, type Id } from "./convex";

/** Width of the blurred preview stored with an image. */
const PREVIEW_WIDTH = 16;
/** Width the focal point estimate looks at. */
const SALIENCY_WIDTH = 64;

interface ImagePreview {
  lqip?: string;
  dominantColor?: string;
  focalPoint?: { x: number; y: number };
}

/**
 * A suggested focal point (AST-06, docs/ASSETS.md): where the image has the most detail. Each
 * pixel of a small grayscale copy scores its local contrast (the gradient's size) plus how far
 * its color is from the image's average, so a sharp or distinct subject outweighs a plain
 * background. The point is the center of the top 5% of scores, weighted by score squared, so
 * the strongest region wins over scattered texture. Flat images get none.
 */
function estimateFocalPoint(
  pixels: Uint8ClampedArray,
  width: number,
  height: number,
): { x: number; y: number } | undefined {
  const count = width * height;
  const luma = new Float32Array(count);
  let red = 0;
  let green = 0;
  let blue = 0;
  for (let i = 0; i < count; i += 1) {
    const r = pixels[i * 4] ?? 0;
    const g = pixels[i * 4 + 1] ?? 0;
    const b = pixels[i * 4 + 2] ?? 0;
    luma[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    red += r;
    green += g;
    blue += b;
  }
  red /= count;
  green /= count;
  blue /= count;
  const scores = new Float32Array(count);
  for (let y = 1; y < height - 1; y += 1) {
    for (let x = 1; x < width - 1; x += 1) {
      const i = y * width + x;
      const gradient =
        Math.abs((luma[i + 1] ?? 0) - (luma[i - 1] ?? 0)) +
        Math.abs((luma[i + width] ?? 0) - (luma[i - width] ?? 0));
      const distinct =
        Math.abs((pixels[i * 4] ?? 0) - red) +
        Math.abs((pixels[i * 4 + 1] ?? 0) - green) +
        Math.abs((pixels[i * 4 + 2] ?? 0) - blue);
      scores[i] = gradient + distinct / 3;
    }
  }
  const sorted = [...scores].sort((a, b) => b - a);
  const threshold = sorted[Math.floor(count / 20)] ?? 0;
  if ((sorted[0] ?? 0) < 24) return undefined;
  let total = 0;
  let sumX = 0;
  let sumY = 0;
  for (let i = 0; i < count; i += 1) {
    const score = scores[i] ?? 0;
    if (score <= threshold) continue;
    total += score * score;
    sumX += (i % width) * score * score;
    sumY += Math.floor(i / width) * score * score;
  }
  if (total === 0) return undefined;
  const round = (value: number) => Math.round(Math.min(1, Math.max(0, value)) * 1000) / 1000;
  return { x: round((sumX / total + 0.5) / width), y: round((sumY / total + 0.5) / height) };
}

/**
 * A tiny WebP preview, the average color and a suggested focal point of an image file, drawn in
 * the browser. Empty for files the browser can't decode (or that aren't images).
 */
async function imagePreview(file: File): Promise<ImagePreview> {
  if (!file.type.startsWith("image/") || file.type === "image/svg+xml") return {};
  try {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d", { willReadFrequently: true });
    if (!context) return {};
    const draw = (width: number) => {
      const height = Math.max(1, Math.round((bitmap.height / bitmap.width) * width));
      canvas.width = width;
      canvas.height = height;
      context.drawImage(bitmap, 0, 0, width, height);
      return { height, pixels: context.getImageData(0, 0, width, height).data };
    };
    const detail = draw(SALIENCY_WIDTH);
    const focalPoint = estimateFocalPoint(detail.pixels, SALIENCY_WIDTH, detail.height);
    const preview = draw(PREVIEW_WIDTH);
    const lqip = canvas.toDataURL("image/webp", 0.5);
    // Averaging the preview's pixels gives the dominant tone well enough for a placeholder.
    let red = 0;
    let green = 0;
    let blue = 0;
    for (let i = 0; i < preview.pixels.length; i += 4) {
      red += preview.pixels[i] ?? 0;
      green += preview.pixels[i + 1] ?? 0;
      blue += preview.pixels[i + 2] ?? 0;
    }
    const count = preview.pixels.length / 4;
    const hex = [red, green, blue]
      .map((sum) =>
        Math.round(sum / count)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("");
    bitmap.close();
    return {
      ...(lqip.length <= 4096 ? { lqip } : {}),
      dominantColor: `#${hex}`,
      ...(focalPoint ? { focalPoint } : {}),
    };
  } catch {
    return {};
  }
}

export interface UploadResult {
  file: File;
  assetId: Id<"assets">;
  duplicate: boolean;
}

/** Uploads one file to storage; returns its storage id. */
export async function store(uploadUrl: string, file: File): Promise<Id<"_storage">> {
  const response = await fetch(uploadUrl, {
    method: "POST",
    headers: { "Content-Type": file.type || "application/octet-stream" },
    body: file,
  });
  if (!response.ok) throw new Error(`Uploading ${file.name} failed (${response.status})`);
  const { storageId }: { storageId: Id<"_storage"> } = await response.json();
  return storageId;
}

/**
 * Uploads files to an environment's asset library (into `folderId` when given): each file goes
 * to its own upload URL, then becomes an asset with a preview, dominant color and suggested
 * focal point computed here. Files already in the library come back as the existing asset
 * (`duplicate`).
 */
export function useUploader() {
  const generateUploadUrl = useConvexMutation(api.assets.generateUploadUrl);
  const create = useConvexMutation(api.assets.create);

  return async (
    environmentId: Id<"environments">,
    files: readonly File[],
    folderId?: Id<"assetFolders">,
  ) => {
    const results: UploadResult[] = [];
    for (const file of files) {
      const [uploadUrl, preview] = await Promise.all([
        generateUploadUrl({ environmentId }),
        imagePreview(file),
      ]);
      const storageId = await store(uploadUrl, file);
      const result = await create({
        environmentId,
        storageId,
        fileName: file.name,
        ...preview,
        ...(folderId ? { folderId } : {}),
      });
      results.push({ file, ...result });
    }
    return results;
  };
}

/** Replaces an asset's file, keeping its id and URL (docs/ASSETS.md). */
export function useReplacer() {
  const generateUploadUrl = useConvexMutation(api.assets.generateUploadUrl);
  const replaceFile = useConvexMutation(api.assets.replaceFile);

  return async (environmentId: Id<"environments">, assetId: Id<"assets">, file: File) => {
    const [uploadUrl, preview] = await Promise.all([
      generateUploadUrl({ environmentId }),
      imagePreview(file),
    ]);
    const storageId = await store(uploadUrl, file);
    await replaceFile({ assetId, storageId, fileName: file.name, ...preview });
  };
}
