import { unzipSync, zipSync } from "fflate";

/**
 * Zips files by path. Text parts are deflated; asset files, mostly compressed formats already,
 * are stored as they are.
 */
export function zipFiles(files: Record<string, Uint8Array>): Uint8Array {
  return zipSync(
    Object.fromEntries(
      Object.entries(files).map(([path, bytes]) => [
        path,
        [bytes, { level: path.startsWith("assets/") ? 0 : 6 }],
      ]),
    ),
  );
}

/**
 * The files of a zip by path. A zip of a bundle folder (`bundle/manifest.json`, …) is read as if
 * the folder were its root.
 */
export function unzipFiles(bytes: Uint8Array): Record<string, Uint8Array> {
  const files = Object.fromEntries(
    Object.entries(unzipSync(bytes)).filter(([path]) => !path.endsWith("/")),
  );
  if (files["manifest.json"]) return files;
  const nested = Object.keys(files).find((path) => path.endsWith("/manifest.json"));
  if (!nested) return files;
  const root = nested.slice(0, -"manifest.json".length);
  return Object.fromEntries(
    Object.entries(files)
      .filter(([path]) => path.startsWith(root))
      .map(([path, file]) => [path.slice(root.length), file]),
  );
}
