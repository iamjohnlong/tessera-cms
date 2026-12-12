import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, sep } from "node:path";
import { gunzipSync } from "node:zlib";
import { type Bundle, bundleFiles, readBundle, unzipFiles, zipFiles } from "@tessera-cms/importers";

/** Reading and writing bundles on disk: a `.zip`, or a directory of the bundle's files. */

async function readDirectory(root: string): Promise<Record<string, Uint8Array>> {
  const files: Record<string, Uint8Array> = {};
  for (const entry of await readdir(root, { recursive: true, withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const path = join(entry.parentPath, entry.name);
    files[relative(root, path).split(sep).join("/")] = await readFile(path);
  }
  return files;
}

export async function readBundlePath(path: string): Promise<Bundle> {
  const info = await stat(path);
  return readBundle(
    info.isDirectory() ? await readDirectory(path) : unzipFiles(await readFile(path)),
  );
}

/** Writes the bundle as a zip when `path` ends in `.zip`, else as a directory. */
export async function writeBundlePath(path: string, bundle: Bundle): Promise<void> {
  const files = bundleFiles(bundle);
  if (path.endsWith(".zip")) {
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, zipFiles(files));
    return;
  }
  for (const [name, bytes] of Object.entries(files)) {
    const target = join(path, ...name.split("/"));
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, bytes);
  }
}

/**
 * The files of a `.tar.gz` (Sanity's export), by path without the top directory. Reads plain
 * and ustar entries and pax long names.
 */
export function untarGz(bytes: Uint8Array): Record<string, Uint8Array> {
  const tar = gunzipSync(bytes);
  const decoder = new TextDecoder();
  const text = (start: number, length: number) =>
    decoder.decode(tar.subarray(start, start + length)).replace(/\0.*$/s, "");
  const files: Record<string, Uint8Array> = {};
  let longName: string | undefined;
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const name = text(offset, 100);
    if (!name) break;
    const size = Number.parseInt(text(offset + 124, 12).trim() || "0", 8);
    const type = text(offset + 156, 1);
    const prefix = text(offset + 345, 155);
    const body = tar.subarray(offset + 512, offset + 512 + size);
    offset += 512 + Math.ceil(size / 512) * 512;
    if (type === "x") {
      longName = /\d+ path=([^\n]*)\n/.exec(decoder.decode(body))?.[1];
      continue;
    }
    const path = longName ?? (prefix ? `${prefix}/${name}` : name);
    longName = undefined;
    if (type !== "0" && type !== "") continue;
    files[path.split("/").slice(1).join("/")] = body;
  }
  return files;
}
