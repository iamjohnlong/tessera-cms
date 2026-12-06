import { describe, expect, it } from "vitest";
import { assetKind, imageSize, mimeAllowed } from "./assets";
import { imgproxyPath, signImgproxyPath } from "./imageUrl";

const bytes = (...parts: (number[] | string)[]) =>
  new Uint8Array(
    parts.flatMap((part) =>
      typeof part === "string" ? [...part].map((c) => c.charCodeAt(0)) : part,
    ),
  );
const u16be = (n: number) => [n >> 8, n & 0xff];
const u32be = (n: number) => [n >>> 24, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff];

describe("mimeAllowed and assetKind", () => {
  it("match exact types and wildcards", () => {
    expect(mimeAllowed(["image/*", "application/pdf"], "image/png")).toBe(true);
    expect(mimeAllowed(["image/*", "application/pdf"], "application/pdf")).toBe(true);
    expect(mimeAllowed(["image/*"], "video/mp4")).toBe(false);
    expect(mimeAllowed(undefined, "video/mp4")).toBe(true);
    expect([
      assetKind("image/webp"),
      assetKind("application/pdf"),
      assetKind("application/zip"),
    ]).toEqual(["image", "document", "other"]);
  });
});

describe("imageSize", () => {
  it("reads PNG, GIF, WebP and SVG headers", () => {
    const png = bytes([0x89], "PNG\r\n\x1a\n", u32be(13), "IHDR", u32be(640), u32be(480));
    expect(imageSize(png)).toEqual({ width: 640, height: 480 });
    expect(imageSize(bytes("GIF89a", [0x20, 0x03, 0x58, 0x02]))).toEqual({
      width: 800,
      height: 600,
    });
    const webp = bytes(
      "RIFF",
      [0, 0, 0, 0],
      "WEBPVP8X",
      [10, 0, 0, 0],
      [0, 0, 0, 0],
      [0xff, 0x03, 0x00],
      [0x7f, 0x02, 0x00],
    );
    expect(imageSize(webp)).toEqual({ width: 1024, height: 640 });
    expect(
      imageSize(
        new TextEncoder().encode(
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 80"></svg>',
        ),
      ),
    ).toEqual({
      width: 120,
      height: 80,
    });
  });

  it("reads JPEG frames, swapping sides for rotated EXIF orientation", () => {
    const frame = [0xff, 0xc0, ...u16be(17), 8, ...u16be(300), ...u16be(400), 3];
    expect(imageSize(bytes([0xff, 0xd8], frame))).toEqual({ width: 400, height: 300 });
    // APP1 with a little-endian TIFF header and one IFD entry: orientation 6.
    const exif = bytes(
      "Exif",
      [0, 0],
      "II",
      [42, 0],
      [8, 0, 0, 0],
      [1, 0],
      [0x12, 0x01, 3, 0, 1, 0, 0, 0, 6, 0, 0, 0],
    );
    const app1 = [0xff, 0xe1, ...u16be(exif.length + 2), ...exif];
    expect(imageSize(bytes([0xff, 0xd8], app1, frame))).toEqual({ width: 300, height: 400 });
  });

  it("returns null for other or truncated files", () => {
    expect(imageSize(bytes("%PDF-1.7"))).toBeNull();
    expect(imageSize(bytes([0xff, 0xd8, 0xff]))).toBeNull();
  });
});

describe("imgproxy", () => {
  it("signs paths like imgproxy's documented example", async () => {
    const path =
      "/rs:fill:300:400:0/g:sm/aHR0cDovL2V4YW1w/bGUuY29tL2ltYWdl/cy9jdXJpb3NpdHku/anBn.png";
    expect(
      await signImgproxyPath(
        { baseUrl: "http://imgproxy.example.com/", key: "736563726574", salt: "68656C6C6F" },
        path,
      ),
    ).toBe(`http://imgproxy.example.com/oKfUtW34Dvo2BGQehJFR4Nr0_rIjOtdtzJ3QFsUcXH8${path}`);
  });

  it("builds processing options with the focal point for cover crops", () => {
    expect(
      imgproxyPath(
        "http://example.com/images/curiosity.jpg",
        { width: 300, height: 400, format: "webp", quality: 80, dpr: 2 },
        { x: 0.25, y: 0.5 },
      ),
    ).toBe(
      "/rs:fill:300:400:0/g:fp:0.25:0.5/q:80/dpr:2/aHR0cDovL2V4YW1wbGUuY29tL2ltYWdlcy9jdXJpb3NpdHkuanBn.webp",
    );
    expect(
      imgproxyPath("http://x.dev/a.png", { width: 100, fit: "contain" }, { x: 0.1, y: 0.1 }),
    ).toBe("/rs:fit:100:0:0/aHR0cDovL3guZGV2L2EucG5n");
  });
});
