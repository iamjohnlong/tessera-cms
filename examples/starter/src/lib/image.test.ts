import { describe, expect, it } from "vitest";
import { imageUrls, objectPosition } from "./image";

const vercel = { hosts: ["happy-otter-123.convex.site", "happy-otter-123.convex.cloud"] };
const photo = {
  url: "https://happy-otter-123.convex.site/assets/a1/cover.jpg",
  mimeType: "image/jpeg",
  width: 800,
};
const imgproxy =
  "https://img.example.com/sig/w:480/x 480w, https://img.example.com/sig/w:960/x 960w";

describe("imageUrls", () => {
  it("builds the srcset from the configured sizes, never wider than the original", () => {
    const urls = imageUrls({ ...photo, srcSet: imgproxy }, vercel);
    const encoded = encodeURIComponent(photo.url);
    expect(urls.srcset).toBe(
      [320, 480, 640, 768].map((w) => `/_vercel/image?url=${encoded}&w=${w}&q=75 ${w}w`).join(", "),
    );
    expect(urls.src).toBe(`/_vercel/image?url=${encoded}&w=768&q=75`);
  });

  it("asks for the smallest size when the original is narrower", () => {
    expect(imageUrls({ ...photo, width: 100 }, vercel).srcset).toBe(
      `/_vercel/image?url=${encodeURIComponent(photo.url)}&w=320&q=75 320w`,
    );
  });

  it("keeps SVGs, other files and other hosts as they are", () => {
    const svg = {
      url: "https://happy-otter-123.convex.site/assets/a2/logo.svg",
      mimeType: "image/svg+xml",
    };
    expect(imageUrls(svg, vercel)).toEqual({ src: svg.url });
    const pdf = { url: "https://happy-otter-123.convex.site/assets/a3/file.pdf" };
    expect(imageUrls(pdf, vercel)).toEqual({ src: pdf.url });
    const elsewhere = { ...photo, url: "https://images.example.com/cover.jpg" };
    expect(imageUrls(elsewhere, vercel)).toEqual({ src: elsewhere.url });
  });

  it("falls back to Tessera's srcSet, else the original, off Vercel", () => {
    expect(imageUrls({ ...photo, srcSet: imgproxy }, null)).toEqual({
      src: photo.url,
      srcset: imgproxy,
    });
    expect(imageUrls(photo, null)).toEqual({ src: photo.url });
  });
});

describe("objectPosition", () => {
  it("turns a focal point into percentages", () => {
    expect(objectPosition({ x: 0.25, y: 0.755 })).toBe("25% 75.5%");
    expect(objectPosition(null)).toBeUndefined();
  });
});
