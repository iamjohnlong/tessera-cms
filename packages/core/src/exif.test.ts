import { describe, expect, it } from "vitest";
import { imageSize } from "./assets";
import { locateExif, readExif, stripGps } from "./exif";

type Value =
  | { type: "ascii"; text: string }
  | { type: "short"; values: number[] }
  | { type: "long"; values: number[] }
  | { type: "byte"; values: number[] }
  | { type: "rational"; values: [number, number][] };

const TYPE_IDS = { byte: 1, ascii: 2, short: 3, long: 4, rational: 5 } as const;

/**
 * A little- or big-endian TIFF block with IFD0, an Exif IFD and a GPS IFD. Pointers to the
 * sub-directories are filled in by the builder.
 */
function tiffBlock(
  dirs: { image: [number, Value][]; photo: [number, Value][]; gps: [number, Value][] },
  little = true,
): Uint8Array {
  const buffer = new Uint8Array(4096);
  const view = new DataView(buffer.buffer);
  const u16 = (at: number, value: number) => view.setUint16(at, value, little);
  const u32 = (at: number, value: number) => view.setUint32(at, value, little);
  buffer.set(little ? [0x49, 0x49] : [0x4d, 0x4d], 0);
  u16(2, 42);
  u32(4, 8);
  let data = 2048;
  const writeIfd = (at: number, entries: [number, Value][]) => {
    u16(at, entries.length);
    entries.forEach(([tag, value], index) => {
      const entry = at + 2 + index * 12;
      u16(entry, tag);
      u16(entry + 2, TYPE_IDS[value.type]);
      let bytes: number[];
      if (value.type === "ascii") bytes = [...new TextEncoder().encode(`${value.text}\0`)];
      else if (value.type === "byte") bytes = value.values;
      else {
        const scratch = new DataView(new ArrayBuffer(64));
        let size = 0;
        for (const item of value.values) {
          if (value.type === "short") {
            scratch.setUint16(size, item as number, little);
            size += 2;
          } else if (value.type === "long") {
            scratch.setUint32(size, item as number, little);
            size += 4;
          } else {
            const [numerator, denominator] = item as [number, number];
            scratch.setUint32(size, numerator, little);
            scratch.setUint32(size + 4, denominator, little);
            size += 8;
          }
        }
        bytes = [...new Uint8Array(scratch.buffer, 0, size)];
      }
      const count =
        value.type === "ascii" || value.type === "byte"
          ? bytes.length
          : value.type === "short"
            ? value.values.length
            : value.values.length;
      u32(entry + 4, count);
      if (bytes.length <= 4) buffer.set(bytes, entry + 8);
      else {
        u32(entry + 8, data);
        buffer.set(bytes, data);
        data += bytes.length + (bytes.length % 2);
      }
    });
    u32(at + 2 + entries.length * 12, 0);
    return at + 2 + entries.length * 12 + 4;
  };
  const photoAt = 512;
  const gpsAt = 1024;
  writeIfd(8, [
    ...dirs.image,
    [0x8769, { type: "long", values: [photoAt] }],
    ...(dirs.gps.length
      ? ([[0x8825, { type: "long", values: [gpsAt] }]] as [number, Value][])
      : []),
  ]);
  writeIfd(photoAt, dirs.photo);
  if (dirs.gps.length) writeIfd(gpsAt, dirs.gps);
  return buffer.slice(0, data);
}

const camera = {
  image: [
    [0x010f, { type: "ascii", text: "FUJIFILM" }],
    [0x0110, { type: "ascii", text: "X-T5" }],
    [0x0112, { type: "short", values: [1] }],
  ] as [number, Value][],
  photo: [
    [0x829a, { type: "rational", values: [[1, 250]] }],
    [0x829d, { type: "rational", values: [[28, 10]] }],
    [0x8827, { type: "short", values: [400] }],
    [0x9003, { type: "ascii", text: "2026:05:01 13:45:10" }],
    [0x9011, { type: "ascii", text: "+02:00" }],
    [0x920a, { type: "rational", values: [[35, 1]] }],
    [0xa434, { type: "ascii", text: "XF35mmF1.4 R" }],
  ] as [number, Value][],
  gps: [
    [0x0001, { type: "ascii", text: "N" }],
    [
      0x0002,
      {
        type: "rational",
        values: [
          [52, 1],
          [31, 1],
          [1234, 100],
        ],
      },
    ],
    [0x0003, { type: "ascii", text: "E" }],
    [
      0x0004,
      {
        type: "rational",
        values: [
          [13, 1],
          [24, 1],
          [3600, 100],
        ],
      },
    ],
    [0x0005, { type: "byte", values: [0] }],
    [0x0006, { type: "rational", values: [[345, 10]] }],
  ] as [number, Value][],
};

const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description exif:GPSLatitude="52,31.2N" exif:GPSLongitude="13,24.6E"><exif:GPSAltitude>345/10</exif:GPSAltitude></rdf:Description></rdf:RDF></x:xmpmeta>`;

/** A JPEG: SOI, APP1 Exif, optional APP1 XMP, a 640×480 frame header, then "image data". */
function jpeg(tiff: Uint8Array, xmp?: string): Uint8Array {
  const segment = (marker: number, body: Uint8Array) => {
    const out = new Uint8Array(4 + body.length);
    out.set([0xff, marker, (body.length + 2) >> 8, (body.length + 2) & 0xff]);
    out.set(body, 4);
    return out;
  };
  const exif = new Uint8Array([...new TextEncoder().encode("Exif\0\0"), ...tiff]);
  const parts = [
    new Uint8Array([0xff, 0xd8]),
    segment(0xe1, exif),
    ...(xmp
      ? [segment(0xe1, new TextEncoder().encode(`http://ns.adobe.com/xap/1.0/\0${xmp}`))]
      : []),
    segment(
      0xc0,
      new Uint8Array([8, 0x01, 0xe0, 0x02, 0x80, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]),
    ),
    segment(0xda, new Uint8Array([1, 1, 0, 0, 0x3f, 0])),
    new Uint8Array([0x12, 0x34, 0x56, 0xff, 0xd9]),
  ];
  const out = new Uint8Array(parts.reduce((sum, part) => sum + part.length, 0));
  let at = 0;
  for (const part of parts) {
    out.set(part, at);
    at += part.length;
  }
  return out;
}

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function png(tiff: Uint8Array): Uint8Array {
  const chunk = (type: string, data: Uint8Array) => {
    const out = new Uint8Array(12 + data.length);
    const view = new DataView(out.buffer);
    view.setUint32(0, data.length);
    out.set(new TextEncoder().encode(type), 4);
    out.set(data, 8);
    view.setUint32(8 + data.length, crc32(out.subarray(4, 8 + data.length)));
    return out;
  };
  const ihdr = new Uint8Array(13);
  new DataView(ihdr.buffer).setUint32(0, 10);
  new DataView(ihdr.buffer).setUint32(4, 20);
  const parts = [
    new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr),
    chunk("eXIf", tiff),
    chunk("IEND", new Uint8Array()),
  ];
  return new Uint8Array(parts.flatMap((part) => [...part]));
}

describe("readExif", () => {
  it("reads camera, lens, exposure, time and location from a JPEG", () => {
    expect(readExif(jpeg(tiffBlock(camera)))).toEqual({
      make: "FUJIFILM",
      model: "X-T5",
      lens: "XF35mmF1.4 R",
      takenAt: "2026-05-01T13:45:10+02:00",
      exposureTime: 0.004,
      fNumber: 2.8,
      iso: 400,
      focalLength: 35,
      orientation: 1,
      gps: { lat: 52.5200944, lng: 13.41, altitude: 34.5 },
    });
  });

  it("reads big-endian blocks, southern and western coordinates, and a PNG eXIf chunk", () => {
    const south = {
      ...camera,
      gps: camera.gps.map(([tag, value]): [number, Value] =>
        tag === 0x0001
          ? [tag, { type: "ascii", text: "S" }]
          : tag === 0x0003
            ? [tag, { type: "ascii", text: "W" }]
            : [tag, value],
      ),
    };
    const exif = readExif(png(tiffBlock(south, false)));
    expect(exif?.gps).toEqual({ lat: -52.5200944, lng: -13.41, altitude: 34.5 });
    expect(exif?.make).toBe("FUJIFILM");
  });

  it("returns null for files without EXIF and survives a truncated block", () => {
    expect(readExif(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0]))).toBeNull();
    const file = jpeg(tiffBlock(camera));
    expect(() => readExif(file.subarray(0, 40))).not.toThrow();
  });

  it("leaves out the location when there is none and a local time without offset", () => {
    const exif = readExif(
      jpeg(
        tiffBlock({
          image: camera.image,
          photo: [[0x9003, { type: "ascii", text: "2025:12:24 18:00:00" }]],
          gps: [],
        }),
      ),
    );
    expect(exif?.gps).toBeUndefined();
    expect(exif?.takenAt).toBe("2025-12-24T18:00:00");
  });
});

describe("stripGps", () => {
  it("removes the GPS directory and XMP location of a JPEG, keeping its length and the rest", () => {
    const file = jpeg(tiffBlock(camera), XMP);
    const result = stripGps(file);
    expect(result.status).toBe("removed");
    if (result.status !== "removed") return;
    expect(result.bytes.length).toBe(file.length);
    const after = readExif(result.bytes);
    expect(after?.gps).toBeUndefined();
    expect(after?.gpsRemoved).toBe(true);
    expect(after?.make).toBe("FUJIFILM");
    expect(after?.takenAt).toBe("2026-05-01T13:45:10+02:00");
    const text = new TextDecoder("latin1").decode(result.bytes);
    expect(text).not.toContain("52,31.2N");
    expect(text).not.toContain("345/10");
    expect(text).toContain('exif:GPSLatitude="');
    // The image itself (frame header and data) is untouched, so it still decodes the same.
    expect(imageSize(result.bytes)).toEqual({ width: 640, height: 480 });
    expect([...result.bytes.subarray(-5)]).toEqual([0x12, 0x34, 0x56, 0xff, 0xd9]);
    // The input wasn't changed.
    expect(readExif(file)?.gps).toBeDefined();
  });

  it("rewrites a PNG chunk's CRC after removing its location", () => {
    const file = png(tiffBlock(camera));
    const result = stripGps(file);
    if (result.status !== "removed") throw new Error("expected removal");
    const location = locateExif(result.bytes);
    expect(location?.chunk).toBeDefined();
    const view = new DataView(result.bytes.buffer);
    const at = location?.chunk ?? 0;
    const length = view.getUint32(at);
    expect(view.getUint32(at + 8 + length)).toBe(
      crc32(result.bytes.subarray(at + 4, at + 8 + length)),
    );
    expect(readExif(result.bytes)?.gps).toBeUndefined();
  });

  it("says when there is nothing to remove, and when more bytes are needed", () => {
    const plain = jpeg(tiffBlock({ image: camera.image, photo: camera.photo, gps: [] }));
    expect(stripGps(plain).status).toBe("none");
    const file = jpeg(tiffBlock(camera));
    const head = file.subarray(0, 100);
    expect(stripGps(head)).toEqual({
      status: "incomplete",
      needBytes: locateExif(file)?.end,
    });
  });
});
