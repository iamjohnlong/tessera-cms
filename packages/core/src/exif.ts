import { type Infer, v } from "convex/values";

/**
 * Photo metadata (AST-02, docs/ASSETS.md): reading EXIF (camera, lens, exposure, when the photo
 * was taken, where) from an image's first bytes, and removing the location (GPS) from a file
 * without changing its length, so a large file is rewritten only where its metadata sits.
 *
 * EXIF is a TIFF structure. Its container differs per format: a JPEG APP1 segment, a PNG `eXIf`
 * chunk, a WebP `EXIF` chunk, an `Exif` item of HEIC/AVIF, or the whole file for TIFF.
 * Removing GPS empties the GPS directory in place (its entries and values become zeros, the
 * directory then has no entries) and blanks GPS values in a JPEG's XMP packet.
 */

export const assetGpsV = v.object({
  lat: v.number(),
  lng: v.number(),
  /** Meters above sea level. */
  altitude: v.optional(v.number()),
});

export const assetExifV = v.object({
  make: v.optional(v.string()),
  model: v.optional(v.string()),
  lens: v.optional(v.string()),
  /**
   * When the photo was taken, ISO 8601: with the camera's UTC offset when it recorded one
   * (`2026-05-01T13:45:10+02:00`), else the camera's local time (`2026-05-01T13:45:10`).
   */
  takenAt: v.optional(v.string()),
  /** Seconds. */
  exposureTime: v.optional(v.number()),
  fNumber: v.optional(v.number()),
  iso: v.optional(v.number()),
  /** Millimeters. */
  focalLength: v.optional(v.number()),
  /** EXIF orientation, 1–8. */
  orientation: v.optional(v.number()),
  /** Where it was taken; absent when the file has no location or it was removed. */
  gps: v.optional(assetGpsV),
  /** The location was removed from the file on upload. */
  gpsRemoved: v.optional(v.boolean()),
  /** The file still holds a location that couldn't be removed (it isn't recorded here). */
  gpsInFile: v.optional(v.boolean()),
});
export type AssetExif = Infer<typeof assetExifV>;

/** Where a file's EXIF (TIFF) block is, possibly beyond the bytes at hand. */
export interface ExifLocation {
  container: "jpeg" | "png" | "webp" | "heif" | "tiff";
  /** Offset of the TIFF header (`II*\0` or `MM\0*`). */
  start: number;
  /** End of the block (exclusive). May exceed the bytes given; read that many to reach it. */
  end: number;
  /** PNG: the chunk's offset, whose CRC changes with its data. */
  chunk?: number;
}

const ascii = (bytes: Uint8Array, start: number, length: number) =>
  String.fromCharCode(...bytes.subarray(start, start + length));

const viewOf = (bytes: Uint8Array) =>
  new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

/** Offset of a TIFF header at `at`, skipping an `Exif\0\0` prefix some writers add. */
const tiffAt = (bytes: Uint8Array, at: number) => (ascii(bytes, at, 4) === "Exif" ? at + 6 : at);

function locateJpeg(bytes: Uint8Array, view: DataView): ExifLocation | null {
  let offset = 2;
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) return null;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    // Start of scan: image data follows, no more metadata.
    if (marker === 0xda) return null;
    const length = view.getUint16(offset + 2);
    if (marker === 0xe1 && ascii(bytes, offset + 4, 6) === "Exif\0\0") {
      return { container: "jpeg", start: offset + 10, end: offset + 2 + length };
    }
    offset += 2 + length;
  }
  return null;
}

function locatePng(bytes: Uint8Array, view: DataView): ExifLocation | null {
  let offset = 8;
  while (offset + 8 <= bytes.length) {
    const length = view.getUint32(offset);
    const type = ascii(bytes, offset + 4, 4);
    if (type === "eXIf") {
      return {
        container: "png",
        start: tiffAt(bytes, offset + 8),
        end: offset + 8 + length,
        chunk: offset,
      };
    }
    if (type === "IDAT" || type === "IEND") return null;
    offset += 12 + length;
  }
  return null;
}

function locateWebp(bytes: Uint8Array, view: DataView): ExifLocation | null {
  let offset = 12;
  while (offset + 8 <= bytes.length) {
    const size = view.getUint32(offset + 4, true);
    if (ascii(bytes, offset, 4) === "EXIF") {
      return { container: "webp", start: tiffAt(bytes, offset + 8), end: offset + 8 + size };
    }
    offset += 8 + size + (size % 2);
  }
  return null;
}

/** Reads an unsigned integer of 0, 4 or 8 bytes (larger offsets than 2^53 don't occur). */
function uint(view: DataView, offset: number, size: number): number {
  if (size === 0) return 0;
  if (size === 4) return view.getUint32(offset);
  if (size === 8) return view.getUint32(offset) * 2 ** 32 + view.getUint32(offset + 4);
  throw new RangeError("Unsupported integer size");
}

/**
 * HEIC/AVIF (ISO base media): the `Exif` item named in `meta/iinf` and placed by `meta/iloc`.
 * Its data starts with a 4-byte offset to the TIFF header.
 */
function locateHeif(bytes: Uint8Array, view: DataView): ExifLocation | null {
  let offset = 0;
  let meta: { start: number; end: number } | null = null;
  while (offset + 8 <= bytes.length) {
    const size = view.getUint32(offset);
    const type = ascii(bytes, offset + 4, 4);
    if (type === "meta") {
      meta = { start: offset + 12, end: offset + size };
      break;
    }
    if (size < 8) return null;
    offset += size;
  }
  if (!meta) return null;
  let exifItem: number | null = null;
  let iloc: { start: number; end: number } | null = null;
  for (let box = meta.start; box + 8 <= Math.min(meta.end, bytes.length); ) {
    const size = view.getUint32(box);
    const type = ascii(bytes, box + 4, 4);
    if (size < 8) return null;
    if (type === "iinf") {
      const version = bytes[box + 8] ?? 0;
      const count = version === 0 ? view.getUint16(box + 12) : view.getUint32(box + 12);
      let entry = box + 12 + (version === 0 ? 2 : 4);
      for (let i = 0; i < count && entry + 8 <= box + size; i++) {
        const entrySize = view.getUint32(entry);
        const entryVersion = bytes[entry + 8] ?? 0;
        if (entryVersion >= 2) {
          const wide = entryVersion === 3;
          const itemId = wide ? view.getUint32(entry + 12) : view.getUint16(entry + 12);
          const typeAt = entry + 12 + (wide ? 4 : 2) + 2;
          if (ascii(bytes, typeAt, 4) === "Exif") exifItem = itemId;
        }
        if (entrySize < 8) break;
        entry += entrySize;
      }
    }
    if (type === "iloc") iloc = { start: box, end: box + size };
    box += size;
  }
  if (exifItem === null || !iloc) return null;
  const version = bytes[iloc.start + 8] ?? 0;
  let at = iloc.start + 12;
  const sizes = view.getUint16(at);
  const offsetSize = sizes >> 12;
  const lengthSize = (sizes >> 8) & 0xf;
  const baseOffsetSize = (sizes >> 4) & 0xf;
  const indexSize = version === 1 || version === 2 ? sizes & 0xf : 0;
  at += 2;
  const count = version < 2 ? view.getUint16(at) : view.getUint32(at);
  at += version < 2 ? 2 : 4;
  for (let i = 0; i < count && at < iloc.end; i++) {
    const itemId = version < 2 ? view.getUint16(at) : view.getUint32(at);
    at += version < 2 ? 2 : 4;
    let method = 0;
    if (version === 1 || version === 2) {
      method = view.getUint16(at) & 0xf;
      at += 2;
    }
    at += 2; // data_reference_index
    const base = uint(view, at, baseOffsetSize);
    at += baseOffsetSize;
    const extents = view.getUint16(at);
    at += 2;
    let first: { offset: number; length: number } | null = null;
    for (let e = 0; e < extents; e++) {
      at += indexSize;
      const extentOffset = uint(view, at, offsetSize);
      at += offsetSize;
      const extentLength = uint(view, at, lengthSize);
      at += lengthSize;
      first ??= { offset: base + extentOffset, length: extentLength };
    }
    if (itemId !== exifItem) continue;
    // Only items stored in the file itself (construction method 0) are reachable.
    if (method !== 0 || !first || first.offset + 4 > bytes.length) return null;
    const start = first.offset + 4 + view.getUint32(first.offset);
    return { container: "heif", start, end: first.offset + first.length };
  }
  return null;
}

/** Where the EXIF block of an image is, from its first bytes; null when it has none. */
export function locateExif(bytes: Uint8Array): ExifLocation | null {
  const view = viewOf(bytes);
  try {
    if (bytes[0] === 0xff && bytes[1] === 0xd8) return locateJpeg(bytes, view);
    if (bytes[0] === 0x89 && ascii(bytes, 1, 3) === "PNG") return locatePng(bytes, view);
    if (ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") {
      return locateWebp(bytes, view);
    }
    if (ascii(bytes, 4, 4) === "ftyp") return locateHeif(bytes, view);
    const head = ascii(bytes, 0, 4);
    if (head === "II*\0" || head === "MM\0*") {
      return { container: "tiff", start: 0, end: bytes.length };
    }
  } catch {
    // A header that ends early reads past the buffer.
  }
  return null;
}

const TYPE_SIZES: Record<number, number> = {
  1: 1,
  2: 1,
  3: 2,
  4: 4,
  5: 8,
  6: 1,
  7: 1,
  8: 2,
  9: 4,
  10: 8,
  11: 4,
  12: 8,
};

interface IfdEntry {
  tag: number;
  type: number;
  count: number;
  /** Absolute offset of the value (inline or out of line). */
  at: number;
  /** Absolute offset of the 12-byte entry. */
  entry: number;
}

/** A TIFF block's directories: entries by tag, with byte order and bounds checked. */
class Tiff {
  readonly little: boolean;
  constructor(
    readonly view: DataView,
    readonly start: number,
    readonly end: number,
  ) {
    const order = view.getUint16(start);
    if (order !== 0x4949 && order !== 0x4d4d) throw new RangeError("Not a TIFF header");
    this.little = order === 0x4949;
  }

  u16 = (at: number) => this.view.getUint16(at, this.little);
  u32 = (at: number) => this.view.getUint32(at, this.little);

  /** The first directory's offset, relative to the block. */
  firstIfd = () => this.u32(this.start + 4);

  /** A directory's entries; offsets are relative to the block, as TIFF stores them. */
  entries(ifd: number): Map<number, IfdEntry> {
    const result = new Map<number, IfdEntry>();
    const at = this.start + ifd;
    if (ifd < 8 || at + 2 > this.end) return result;
    const count = this.u16(at);
    for (let i = 0; i < count; i++) {
      const entry = at + 2 + i * 12;
      if (entry + 12 > this.end) break;
      const type = this.u16(entry + 2);
      const valueCount = this.u32(entry + 4);
      const bytes = (TYPE_SIZES[type] ?? 0) * valueCount;
      const valueAt = bytes <= 4 ? entry + 8 : this.start + this.u32(entry + 8);
      result.set(this.u16(entry), {
        tag: this.u16(entry),
        type,
        count: valueCount,
        at: valueAt,
        entry,
      });
    }
    return result;
  }

  private fits = (entry: IfdEntry) =>
    entry.at + (TYPE_SIZES[entry.type] ?? 0) * entry.count <= this.end;

  text(entry: IfdEntry | undefined): string | undefined {
    if (entry?.type !== 2 || !this.fits(entry)) return undefined;
    const bytes = new Uint8Array(this.view.buffer, this.view.byteOffset + entry.at, entry.count);
    const text = new TextDecoder("utf-8", { fatal: false })
      .decode(bytes)
      .replace(/\0[\s\S]*$/, "")
      .trim();
    return text || undefined;
  }

  numbers(entry: IfdEntry | undefined): number[] {
    if (!entry || !this.fits(entry)) return [];
    const values: number[] = [];
    for (let i = 0; i < entry.count; i++) {
      const size = TYPE_SIZES[entry.type] ?? 0;
      const at = entry.at + i * size;
      switch (entry.type) {
        case 1:
        case 7:
          values.push(this.view.getUint8(at));
          break;
        case 3:
          values.push(this.u16(at));
          break;
        case 4:
          values.push(this.u32(at));
          break;
        case 5: {
          const denominator = this.u32(at + 4);
          values.push(denominator === 0 ? Number.NaN : this.u32(at) / denominator);
          break;
        }
        case 10: {
          const denominator = this.view.getInt32(at + 4, this.little);
          values.push(
            denominator === 0 ? Number.NaN : this.view.getInt32(at, this.little) / denominator,
          );
          break;
        }
        default:
          return [];
      }
    }
    return values;
  }

  number(entry: IfdEntry | undefined): number | undefined {
    const value = this.numbers(entry)[0];
    return value !== undefined && Number.isFinite(value) ? value : undefined;
  }
}

const TAG = {
  make: 0x010f,
  model: 0x0110,
  orientation: 0x0112,
  dateTime: 0x0132,
  exifIfd: 0x8769,
  gpsIfd: 0x8825,
  exposureTime: 0x829a,
  fNumber: 0x829d,
  iso: 0x8827,
  dateTimeOriginal: 0x9003,
  offsetTimeOriginal: 0x9011,
  focalLength: 0x920a,
  lensMake: 0xa433,
  lensModel: 0xa434,
  gpsLatRef: 0x0001,
  gpsLat: 0x0002,
  gpsLngRef: 0x0003,
  gpsLng: 0x0004,
  gpsAltRef: 0x0005,
  gpsAlt: 0x0006,
} as const;

/** `2026:05:01 13:45:10` (+ `+02:00`) as ISO 8601; undefined for blanks and nonsense. */
function isoTime(value: string | undefined, offset: string | undefined): string | undefined {
  const match = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/.exec(value ?? "");
  if (!match || match[1] === "0000") return undefined;
  const local = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6]}`;
  if (Number.isNaN(Date.parse(`${local}Z`))) return undefined;
  return offset && /^[+-]\d{2}:\d{2}$/.test(offset) ? `${local}${offset}` : local;
}

const rounded = (value: number, digits: number) => {
  const scale = 10 ** digits;
  return Math.round(value * scale) / scale;
};

/** Degrees, minutes, seconds (and N/S/E/W) as signed decimal degrees. */
function degrees(parts: number[], ref: string | undefined, limit: number): number | undefined {
  const [deg, min = 0, sec = 0] = parts;
  if (deg === undefined || ![deg, min, sec].every(Number.isFinite)) return undefined;
  const value = (deg + min / 60 + sec / 3600) * (ref === "S" || ref === "W" ? -1 : 1);
  return Math.abs(value) <= limit ? rounded(value, 7) : undefined;
}

/**
 * The photo metadata in an image's first bytes; null when there is none or it lies beyond them.
 * Parsing is defensive: a broken directory gives fewer fields, never an error.
 */
export function readExif(bytes: Uint8Array): AssetExif | null {
  const location = locateExif(bytes);
  if (!location || location.start + 8 > bytes.length) return null;
  try {
    const tiff = new Tiff(viewOf(bytes), location.start, Math.min(location.end, bytes.length));
    const image = tiff.entries(tiff.firstIfd());
    const exifIfd = tiff.number(image.get(TAG.exifIfd));
    const photo = exifIfd ? tiff.entries(exifIfd) : new Map<number, IfdEntry>();
    const gpsIfd = tiff.number(image.get(TAG.gpsIfd));
    const gps = gpsIfd ? tiff.entries(gpsIfd) : new Map<number, IfdEntry>();
    const exif: AssetExif = {};
    const set = <K extends keyof AssetExif>(key: K, value: AssetExif[K] | undefined) => {
      if (value !== undefined) exif[key] = value;
    };
    set("make", tiff.text(image.get(TAG.make)));
    set("model", tiff.text(image.get(TAG.model)));
    const lensMake = tiff.text(photo.get(TAG.lensMake));
    const lensModel = tiff.text(photo.get(TAG.lensModel));
    set(
      "lens",
      lensModel && lensMake && !lensModel.startsWith(lensMake)
        ? `${lensMake} ${lensModel}`
        : lensModel,
    );
    set(
      "takenAt",
      isoTime(
        tiff.text(photo.get(TAG.dateTimeOriginal)) ?? tiff.text(image.get(TAG.dateTime)),
        tiff.text(photo.get(TAG.offsetTimeOriginal)),
      ),
    );
    const exposure = tiff.number(photo.get(TAG.exposureTime));
    set("exposureTime", exposure !== undefined && exposure > 0 ? exposure : undefined);
    const fNumber = tiff.number(photo.get(TAG.fNumber));
    set("fNumber", fNumber !== undefined && fNumber > 0 ? rounded(fNumber, 1) : undefined);
    set("iso", tiff.number(photo.get(TAG.iso)));
    const focal = tiff.number(photo.get(TAG.focalLength));
    set("focalLength", focal !== undefined && focal > 0 ? rounded(focal, 1) : undefined);
    const orientation = tiff.number(image.get(TAG.orientation));
    set(
      "orientation",
      orientation && orientation >= 1 && orientation <= 8 ? orientation : undefined,
    );
    const lat = degrees(tiff.numbers(gps.get(TAG.gpsLat)), tiff.text(gps.get(TAG.gpsLatRef)), 90);
    const lng = degrees(tiff.numbers(gps.get(TAG.gpsLng)), tiff.text(gps.get(TAG.gpsLngRef)), 180);
    if (lat !== undefined && lng !== undefined && !(lat === 0 && lng === 0)) {
      const altitude = tiff.number(gps.get(TAG.gpsAlt));
      const below = tiff.number(gps.get(TAG.gpsAltRef)) === 1;
      exif.gps = {
        lat,
        lng,
        ...(altitude !== undefined ? { altitude: rounded(below ? -altitude : altitude, 1) } : {}),
      };
    }
    // An empty GPS directory is what `stripGps` leaves: the location was removed.
    if (gpsIfd && gps.size === 0) exif.gpsRemoved = true;
    return Object.keys(exif).length > 0 ? exif : null;
  } catch {
    return null;
  }
}

/** CRC-32 (PNG chunks). */
function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/** Blanks GPS values in a JPEG's XMP packets (APP1 `http://ns.adobe.com/xap/1.0/`). */
function blankXmpGps(bytes: Uint8Array): boolean {
  const view = viewOf(bytes);
  let changed = false;
  let offset = 2;
  const namespace = "http://ns.adobe.com/xap/1.0/\0";
  while (offset + 4 <= bytes.length) {
    if (bytes[offset] !== 0xff) break;
    const marker = bytes[offset + 1] ?? 0;
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) {
      offset += 2;
      continue;
    }
    if (marker === 0xda) break;
    const length = view.getUint16(offset + 2);
    const end = Math.min(offset + 2 + length, bytes.length);
    if (marker === 0xe1 && ascii(bytes, offset + 4, namespace.length) === namespace) {
      const start = offset + 4 + namespace.length;
      // Latin-1 keeps one character per byte, so offsets in the text are offsets in the file.
      const text = new TextDecoder("latin1").decode(bytes.subarray(start, end));
      const pattern =
        /(exif:GPS[A-Za-z]*\s*=\s*")([^"]*)"|(<exif:GPS([A-Za-z]*)[^>]*>)([\s\S]*?)(<\/exif:GPS\4>)/g;
      for (const match of text.matchAll(pattern)) {
        const value = match[2] ?? match[5] ?? "";
        const prefix = match[1] ?? match[3] ?? "";
        if (!value.trim()) continue;
        const at = start + (match.index ?? 0) + prefix.length;
        // Spaces keep the XML well formed; nested markup (rdf:Seq) becomes whitespace too.
        bytes.fill(0x20, at, at + value.length);
        changed = true;
      }
    }
    offset += 2 + length;
  }
  return changed;
}

export type GpsStripResult =
  /** No location in the file. */
  | { status: "none" }
  /** `bytes` is the file's start with the location removed, the same length as before. */
  | { status: "removed"; bytes: Uint8Array }
  /** The file has a location (or may have) beyond the bytes given: give `needBytes`. */
  | { status: "incomplete"; needBytes: number };

/**
 * Removes the location from an image's first bytes, in place in a copy: the GPS directory's
 * values and entries become zeros (it then lists nothing) and XMP GPS values become spaces. The
 * result has the same length, so the rest of the file follows unchanged.
 */
export function stripGps(bytes: Uint8Array): GpsStripResult {
  const location = locateExif(bytes);
  const copy = bytes.slice();
  const xmp = bytes[0] === 0xff && bytes[1] === 0xd8 ? blankXmpGps(copy) : false;
  if (!location) return xmp ? { status: "removed", bytes: copy } : { status: "none" };
  if (location.end > bytes.length) return { status: "incomplete", needBytes: location.end };
  let removed = xmp;
  try {
    const view = viewOf(copy);
    const tiff = new Tiff(view, location.start, location.end);
    const gpsIfd = tiff.number(tiff.entries(tiff.firstIfd()).get(TAG.gpsIfd));
    const at = gpsIfd ? location.start + gpsIfd : 0;
    if (gpsIfd && at + 2 <= location.end) {
      const entries = tiff.entries(gpsIfd);
      if (entries.size > 0) {
        for (const entry of entries.values()) {
          const size = (TYPE_SIZES[entry.type] ?? 0) * entry.count;
          if (entry.at !== entry.entry + 8 && entry.at + size <= location.end) {
            copy.fill(0, entry.at, entry.at + size);
          }
        }
        const count = tiff.u16(at);
        copy.fill(0, at, Math.min(at + 2 + count * 12 + 4, location.end));
        removed = true;
      }
    }
  } catch {
    // A broken EXIF block: nothing readable to remove.
  }
  if (!removed) return { status: "none" };
  if (location.container === "png" && location.chunk !== undefined) {
    const view = viewOf(copy);
    const length = view.getUint32(location.chunk);
    const crcAt = location.chunk + 8 + length;
    if (crcAt + 4 > copy.length) return { status: "incomplete", needBytes: crcAt + 4 };
    view.setUint32(crcAt, crc32(copy.subarray(location.chunk + 4, crcAt)));
  }
  return { status: "removed", bytes: copy };
}
