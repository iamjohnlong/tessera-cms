import { describe, expect, it } from "vitest";
import {
  MULTIPART_MAX_PARTS,
  MULTIPART_MIN_PART_BYTES,
  multipartPartCount,
  multipartPartSize,
} from "./assetUpload";
import { transformSourceProblem } from "./imageUrl";

const MiB = 1024 * 1024;

describe("multipart part sizes", () => {
  it("keeps the preferred size until a file needs larger parts to fit the part limit", () => {
    expect(multipartPartSize(100 * MiB)).toBe(16 * MiB);
    expect(multipartPartSize(100 * MiB, MiB)).toBe(MULTIPART_MIN_PART_BYTES);
    const huge = 200 * 1024 * MiB;
    const size = multipartPartSize(huge);
    expect(size % MiB).toBe(0);
    expect(multipartPartCount(huge, size)).toBeLessThanOrEqual(MULTIPART_MAX_PARTS);
    expect(multipartPartCount(12 * MiB, 5 * MiB)).toBe(3);
  });
});

describe("transformSourceProblem", () => {
  const limits = { maxMegapixels: 20, maxBytes: 10 * MiB };
  it("names the limit an original is over, megapixels first", () => {
    expect(transformSourceProblem({ width: 4000, height: 3000, size: MiB }, limits)).toBeNull();
    expect(transformSourceProblem({ width: 8000, height: 6000, size: MiB }, limits)).toBe(
      "The image is 48 megapixels; transforms take originals up to 20",
    );
    expect(transformSourceProblem({ size: 30 * MiB }, limits)).toBe(
      "The image is 30 MB; transforms take originals up to 10 MB",
    );
  });
  it("turns a limit off with 0", () => {
    expect(
      transformSourceProblem(
        { width: 9000, height: 9000, size: 99 * MiB },
        { maxMegapixels: 0, maxBytes: 0 },
      ),
    ).toBeNull();
  });
});
