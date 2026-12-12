import { readExif, stripGps } from "@tessera-cms/core";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { FAKE_R2_ENV, fakeS3 } from "../test/fakeS3";
import { errorCode, newBackend, setupProject } from "../test/setup";
import { api, internal } from "./_generated/api";
import type { Doc, Id } from "./_generated/dataModel";
import { assetFileUrl, signedAssetUrl } from "./lib/assetUrls";

/**
 * Asset storage (AST-01/02/03, docs/ASSETS.md): R2 uploads in one PUT and in parts (resumed),
 * presigned URLs, moving files between storages, photo metadata and location removal, and the
 * transform source cap. The bucket is faked (test/fakeS3.ts).
 */

const MiB = 1024 * 1024;

/** A JPEG with EXIF (camera, lens, time) and a location in EXIF and XMP. */
const PHOTO = Uint8Array.from(
  atob(
    "/9j/4QiSRXhpZgAASUkqAAgAAAAFAA8BAgAJAAAAAAgAABABAgAFAAAACggAABIBAwABAAAAAQAAAGmHBAABAAAAAAIAACWIBAABAAAAAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAHAJqCBQABAAAAEAgAAJ2CBQABAAAAGAgAACeIAwABAAAAkAEAAAOQAgAUAAAAIAgAABGQAgAHAAAANAgAAAqSBQABAAAAPAgAADSkAgANAAAARAgAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAYAAQACAAIAAABOAAAAAgAFAAMAAABSCAAAAwACAAIAAABFAAAABAAFAAMAAABqCAAABQABAAEAAAAAAAAABgAFAAEAAACCCAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAABGVUpJRklMTQAAWC1UNQAAAQAAAPoAAAAcAAAACgAAADIwMjY6MDU6MDEgMTM6NDU6MTAAKzAyOjAwAAAjAAAAAQAAAFhGMzVtbUYxLjQgUgAANAAAAAEAAAAfAAAAAQAAANIEAABkAAAADQAAAAEAAAAYAAAAAQAAABAOAABkAAAAWQEAAAoAAAD/4QDpaHR0cDovL25zLmFkb2JlLmNvbS94YXAvMS4wLwA8eDp4bXBtZXRhIHhtbG5zOng9ImFkb2JlOm5zOm1ldGEvIj48cmRmOlJERj48cmRmOkRlc2NyaXB0aW9uIGV4aWY6R1BTTGF0aXR1ZGU9IjUyLDMxLjJOIiBleGlmOkdQU0xvbmdpdHVkZT0iMTMsMjQuNkUiPjxleGlmOkdQU0FsdGl0dWRlPjM0NS8xMDwvZXhpZjpHUFNBbHRpdHVkZT48L3JkZjpEZXNjcmlwdGlvbj48L3JkZjpSREY+PC94OnhtcG1ldGE+/8AAEQgB4AKAAwERAAIRAQMRAf/aAAgBAQAAPwASNFb/2Q==",
  ),
  (c) => c.charCodeAt(0),
);

let s3: ReturnType<typeof fakeS3>;

beforeEach(() => {
  for (const [name, value] of Object.entries(FAKE_R2_ENV)) vi.stubEnv(name, value);
  s3 = fakeS3();
});

afterEach(() => {
  s3.restore();
  vi.unstubAllEnvs();
  vi.useRealTimers();
});

/** Bytes of a file: a pattern, so parts in the wrong order would show. */
const fileOf = (size: number) =>
  Uint8Array.from({ length: size }, (_, i) => (i * 7 + (i >> 12)) % 251);

/** An asset row that must exist. */
async function rowOf(
  ctx: { db: { get(id: Id<"assets">): Promise<Doc<"assets"> | null> } },
  id: Id<"assets">,
) {
  const row = await ctx.db.get(id);
  if (!row) throw new Error(`asset ${id} is gone`);
  return row;
}

const sha256 = async (bytes: Uint8Array<ArrayBuffer>) =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest("SHA-256", bytes))));

async function setup(storage: "r2" | "convex" = "r2") {
  vi.useFakeTimers();
  if (storage === "r2") vi.stubEnv("TESSERA_ASSET_STORAGE", "r2");
  const t = newBackend();
  const project = await setupProject(t);
  return { t, ...project };
}

describe("uploads to R2", () => {
  it("uploads a large file in parts, resumes after an interruption and hashes it itself", async () => {
    vi.stubEnv("TESSERA_MULTIPART_THRESHOLD_BYTES", String(8 * MiB));
    vi.stubEnv("TESSERA_MULTIPART_PART_BYTES", String(5 * MiB));
    const { t, owner, environmentId } = await setup();
    const bytes = fileOf(12 * MiB);
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "Big Film.mov",
      contentType: "video/quicktime",
      size: bytes.length,
    });
    if (started.method !== "multipart") throw new Error("expected a multipart upload");
    expect(started).toMatchObject({ partSize: 5 * MiB, partCount: 3, keepLocation: false });
    const send = async (numbers: number[]) => {
      const urls = await owner.mutation(api.assetUploads.partUrls, {
        uploadId: started.uploadId,
        partNumbers: numbers,
      });
      for (const { partNumber, url } of urls) {
        const start = (partNumber - 1) * started.partSize;
        const response = await s3.put(url, bytes.slice(start, start + started.partSize));
        expect(response.ok).toBe(true);
      }
    };
    await send([1, 2]);
    // Interrupted: finishing now fails and nothing becomes an asset.
    expect(
      await errorCode(owner.action(api.assetUploads.finish, { uploadId: started.uploadId })),
    ).toBe("VALIDATION_FAILED");
    // Resumed: the bucket's parts are listed, the missing one is sent.
    const resumed = await owner.action(api.assetUploads.resume, { uploadId: started.uploadId });
    expect(resumed?.parts.map((part) => part.partNumber)).toEqual([1, 2]);
    await send([3]);
    const { assetId, duplicate } = await owner.action(api.assetUploads.finish, {
      uploadId: started.uploadId,
    });
    expect(duplicate).toBe(false);
    const asset = await owner.query(api.assets.get, { assetId });
    expect(asset).toMatchObject({ storage: "r2", size: bytes.length, kind: "video" });
    const row = await t.run(async (ctx) => await ctx.db.get(assetId));
    expect(row?.objectKey).toMatch(/^assets\/[0-9a-f-]+\/Big-Film\.mov$/);
    expect(row?.sha256).toBe(await sha256(bytes));
    expect(s3.objects.get(row?.objectKey ?? "")?.bytes).toEqual(bytes);
    // The upload is used up.
    expect(await owner.action(api.assetUploads.resume, { uploadId: started.uploadId })).toBeNull();
    expect(await t.run(async (ctx) => await ctx.db.query("assetUploads").collect())).toEqual([]);
  }, 30_000);

  it("refuses part numbers outside the upload", async () => {
    vi.stubEnv("TESSERA_MULTIPART_THRESHOLD_BYTES", String(8 * MiB));
    const { owner, environmentId } = await setup();
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "a.bin",
      contentType: "application/octet-stream",
      size: 20 * MiB,
    });
    if (started.method !== "multipart") throw new Error("expected a multipart upload");
    expect(
      await errorCode(
        owner.mutation(api.assetUploads.partUrls, { uploadId: started.uploadId, partNumbers: [3] }),
      ),
    ).toBe("VALIDATION_FAILED");
  });

  it("uploads a small file in one PUT and refuses one that isn't the announced size", async () => {
    const { t, owner, environmentId } = await setup();
    const bytes = fileOf(1000);
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "notes.txt",
      contentType: "text/plain",
      size: bytes.length,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    await s3.put(started.url, bytes, "text/plain");
    const { assetId } = await owner.action(api.assetUploads.finish, { uploadId: started.uploadId });
    expect(await owner.query(api.assets.get, { assetId })).toMatchObject({
      storage: "r2",
      mimeType: "text/plain",
      size: 1000,
    });

    const lying = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "small.txt",
      contentType: "text/plain",
      size: 10,
    });
    if (lying.method !== "put") throw new Error("expected one PUT");
    await s3.put(lying.url, fileOf(5000), "text/plain");
    expect(
      await errorCode(owner.action(api.assetUploads.finish, { uploadId: lying.uploadId })),
    ).toBe("VALIDATION_FAILED");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(s3.objects.size).toBe(1);
  });

  it("signs size, type and a short expiry into upload URLs, and commits a copy", async () => {
    const { t, owner, environmentId } = await setup();
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "note.txt",
      contentType: "text/plain",
      size: 100,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    const url = new URL(started.url);
    expect(url.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(url.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toEqual(
      expect.arrayContaining(["content-length", "content-type"]),
    );
    await s3.put(started.url, fileOf(100), "text/plain");
    const { assetId } = await owner.action(api.assetUploads.finish, { uploadId: started.uploadId });
    const row = await owner.query(api.assets.get, { assetId });
    const committedKey = (await t.run(async (ctx) => await ctx.db.get(assetId)))?.objectKey ?? "";
    expect(committedKey).toMatch(/note\.txt$/);
    expect(new URL(started.url).pathname).not.toContain(committedKey);
    // Writing to the old URL afterwards doesn't touch the committed file.
    await s3.put(started.url, fileOf(5000), "text/plain");
    expect(s3.objects.get(committedKey)?.bytes.length).toBe(100);
    expect(row?.size).toBe(100);

    vi.stubEnv("TESSERA_MULTIPART_THRESHOLD_BYTES", String(8 * MiB));
    vi.stubEnv("TESSERA_MULTIPART_PART_BYTES", String(5 * MiB));
    const big = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "big.bin",
      contentType: "application/octet-stream",
      size: 12 * 1024 * 1024,
    });
    if (big.method !== "multipart") throw new Error("expected parts");
    const [part] = await owner.mutation(api.assetUploads.partUrls, {
      uploadId: big.uploadId,
      partNumbers: [1],
    });
    const partUrl = new URL(part?.url ?? "");
    expect(partUrl.searchParams.get("X-Amz-Expires")).toBe("300");
    expect(partUrl.searchParams.get("X-Amz-SignedHeaders")?.split(";")).toContain("content-length");
  });

  it("presigns unsafe R2 files as downloads without forcing their type", async () => {
    const { t, owner, environmentId } = await setup();
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "page.html",
      contentType: "text/html",
      size: 100,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    await s3.put(started.url, fileOf(100), "text/html");
    const { assetId } = await owner.action(api.assetUploads.finish, { uploadId: started.uploadId });
    const stable = await t.query(internal.assetFiles.publicFile, { assetId });
    const url = new URL(stable?.url ?? "");
    expect(url.searchParams.get("response-content-disposition")).toBe(
      "attachment; filename*=UTF-8''page.html",
    );
    expect(url.searchParams.get("response-content-type")).toBeNull();
  });

  it("serves R2 files through presigned URLs that stay the same for a while", async () => {
    // URLs are signed per 10-minute window: start mid-window, before any write, so the
    // one-second step below can't cross a window boundary.
    vi.setSystemTime(Date.UTC(2026, 11, 9, 12, 5));
    const { t, owner, environmentId } = await setup();
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "doc.pdf",
      contentType: "application/pdf",
      size: 2000,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    await s3.put(started.url, fileOf(2000), "application/pdf");
    const { assetId } = await owner.action(api.assetUploads.finish, { uploadId: started.uploadId });
    const first = await owner.query(api.assets.get, { assetId });
    const url = new URL(first?.url ?? "");
    expect(url.origin + url.pathname).toMatch(
      /^http:\/\/127\.0\.0\.1:9000\/tessera-test\/assets\//,
    );
    expect(url.searchParams.get("X-Amz-Signature")).toBeTruthy();
    vi.advanceTimersByTime(1000);
    expect((await owner.query(api.assets.get, { assetId }))?.url).toBe(first?.url);

    // The stable URL redirects to a presigned URL that names the file.
    const stable = await t.query(internal.assetFiles.publicFile, { assetId });
    expect(new URL(stable?.url ?? "").searchParams.get("response-content-disposition")).toBe(
      "inline; filename*=UTF-8''doc.pdf",
    );

    // A signed (private) URL redirects to a presigned URL that lives minutes, not hours.
    const signed = await owner.mutation(api.assets.createSignedUrl, { assetId });
    const params = new URL(signed.url).searchParams;
    const file = await t.query(internal.assetFiles.signedFile, {
      assetId,
      expires: params.get("exp") ?? "",
      sig: params.get("sig") ?? "",
      transform: "",
      now: Date.now(),
    });
    if (file?.kind !== "redirect") throw new Error("expected a redirect");
    const presigned = new URL(file.url);
    expect(presigned.searchParams.get("response-content-disposition")).toMatch(/^inline;/);
    expect(presigned.searchParams.get("response-content-type")).toBe("application/pdf");
    expect(Number(presigned.searchParams.get("X-Amz-Expires"))).toBeLessThanOrEqual(300 + 600);
    const response = await fetch(file.url);
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(fileOf(2000));

    // With a public bucket URL, public assets use it.
    vi.stubEnv("R2_PUBLIC_URL", "https://cdn.example.com/");
    const row = await t.run(async (ctx) => await ctx.db.get(assetId));
    expect((await owner.query(api.assets.get, { assetId }))?.url).toBe(
      `https://cdn.example.com/${row?.objectKey}`,
    );
  });

  it("deletes the object with the last asset using it", async () => {
    const { t, owner, environmentId } = await setup();
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "a.txt",
      contentType: "text/plain",
      size: 10,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    await s3.put(started.url, fileOf(10), "text/plain");
    const { assetId } = await owner.action(api.assetUploads.finish, { uploadId: started.uploadId });
    // A clone shares the object.
    const cloneId = await t.run(async (ctx) => {
      const { _id, _creationTime, ...row } = await rowOf(ctx, assetId);
      return await ctx.db.insert("assets", row);
    });
    await owner.mutation(api.assets.remove, { assetId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(s3.objects.size).toBe(1);
    await owner.mutation(api.assets.remove, { assetId: cloneId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    expect(s3.objects.size).toBe(0);
  });
});

describe("moving files between storages", () => {
  async function convexAsset(
    t: Awaited<ReturnType<typeof setup>>["t"],
    owner: Awaited<ReturnType<typeof setup>>["owner"],
    environmentId: Id<"environments">,
    bytes: Uint8Array<ArrayBuffer>,
    fileName: string,
  ) {
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob([bytes], { type: "text/plain" })),
    );
    return (await owner.mutation(api.assets.create, { environmentId, storageId, fileName }))
      .assetId;
  }

  it("moves Convex storage files to R2 in batches, keeping files clones still use", async () => {
    const { t, owner, environmentId } = await setup("convex");
    const first = await convexAsset(t, owner, environmentId, fileOf(100), "one.txt");
    const second = await convexAsset(t, owner, environmentId, fileOf(200), "two.txt");
    const original = await t.run(async (ctx) => (await ctx.db.get(first))?.storageId);
    // A clone of the first shares its file.
    await t.run(async (ctx) => {
      const { _id, _creationTime, ...row } = await rowOf(ctx, first);
      await ctx.db.insert("assets", { ...row, sha256: "clone" });
    });
    await t.mutation(internal.assetMigration.start, {
      to: "r2",
      assetIds: [first, second],
      batchSize: 1,
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const [migration] = await t.query(internal.assetMigration.status, {});
    expect(migration).toMatchObject({ status: "done", moved: 2, failed: 0 });
    for (const [assetId, size] of [
      [first, 100],
      [second, 200],
    ] as const) {
      const row = await t.run(async (ctx) => await ctx.db.get(assetId));
      expect(row?.storageId).toBeUndefined();
      expect(s3.objects.get(row?.objectKey ?? "")?.bytes).toEqual(fileOf(size));
    }
    // The clone still points at the Convex file, which is kept for it.
    expect(await t.run(async (ctx) => original && (await ctx.storage.get(original)) !== null)).toBe(
      true,
    );
  });

  it("resumes a stopped move from its cursor and refuses a second running one", async () => {
    const { t, owner, environmentId } = await setup("convex");
    const first = await convexAsset(t, owner, environmentId, fileOf(10), "a.txt");
    const second = await convexAsset(t, owner, environmentId, fileOf(20), "b.txt");
    const migrationId = await t.run(async (ctx) =>
      ctx.db.insert("assetMigrations", {
        to: "r2",
        status: "stopped",
        assetIds: [first, second],
        cursor: "1",
        batchSize: 1,
        moved: 1,
        skipped: 0,
        failed: 0,
        errors: [],
        startedBy: "cli",
        updatedAt: 0,
      }),
    );
    await t.mutation(internal.assetMigration.resume, { migrationId });
    expect(await errorCode(t.mutation(internal.assetMigration.start, { to: "r2" }))).toBe(
      "CONFLICT",
    );
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const rows = await t.run(async (ctx) => [await ctx.db.get(first), await ctx.db.get(second)]);
    expect(rows[0]?.storageId).toBeDefined();
    expect(rows[1]?.objectKey).toBeDefined();
    expect((await t.query(internal.assetMigration.status, {}))[0]).toMatchObject({
      status: "done",
      moved: 2,
    });
  });

  it("moves files that land in Convex storage on an R2 deployment", async () => {
    const { t, owner, environmentId } = await setup("r2");
    const assetId = await convexAsset(t, owner, environmentId, fileOf(30), "legacy.txt");
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const row = await t.run(async (ctx) => await ctx.db.get(assetId));
    expect(row?.objectKey).toBeDefined();
    expect(row?.storageId).toBeUndefined();
  });
});

describe("photo metadata", () => {
  it("reads EXIF and removes the location from the stored file by default", async () => {
    const { t, owner, environmentId } = await setup("r2");
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "trip.jpg",
      contentType: "image/jpeg",
      size: PHOTO.length,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    await s3.put(started.url, PHOTO, "image/jpeg");
    const { assetId } = await owner.action(api.assetUploads.finish, { uploadId: started.uploadId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const asset = await owner.query(api.assets.get, { assetId });
    expect(asset).toMatchObject({ width: 640, height: 480 });
    expect(asset?.exif).toMatchObject({
      make: "FUJIFILM",
      model: "X-T5",
      lens: "XF35mmF1.4 R",
      takenAt: "2026-05-01T13:45:10+02:00",
      gpsRemoved: true,
    });
    expect(asset?.exif?.gps).toBeUndefined();
    const row = await t.run(async (ctx) => await ctx.db.get(assetId));
    const stored = s3.objects.get(row?.objectKey ?? "")?.bytes ?? new Uint8Array();
    expect(readExif(stored)?.gps).toBeUndefined();
    expect(stripGps(stored).status).toBe("none");
    expect(row?.sha256).toBe(await sha256(new Uint8Array(stored)));
    // The original with the location is gone.
    expect(s3.objects.size).toBe(1);
  });

  it("removes the location from a large R2 photo by copying all but its start in the bucket", async () => {
    const { t, owner, environmentId } = await setup("r2");
    const large = new Uint8Array(PHOTO.length + 6 * MiB);
    large.set(PHOTO, 0);
    large.set(fileOf(6 * MiB), PHOTO.length);
    const started = await owner.action(api.assetUploads.start, {
      environmentId,
      fileName: "large.jpg",
      contentType: "image/jpeg",
      size: large.length,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    await s3.put(started.url, large, "image/jpeg");
    const { assetId } = await owner.action(api.assetUploads.finish, { uploadId: started.uploadId });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const row = await t.run(async (ctx) => await rowOf(ctx, assetId));
    const stored = s3.objects.get(row.objectKey ?? "")?.bytes ?? new Uint8Array();
    expect(stored.length).toBe(large.length);
    expect(readExif(stored)?.gps).toBeUndefined();
    expect(stored.subarray(PHOTO.length)).toEqual(large.subarray(PHOTO.length));
    expect(row.exif?.gpsRemoved).toBe(true);
  }, 30_000);

  it("keeps the location when the project chooses to", async () => {
    const { t, owner, projectId, environmentId } = await setup("convex");
    await owner.mutation(api.assetSettings.setKeepLocation, { projectId, keepLocation: true });
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob([PHOTO], { type: "image/jpeg" })),
    );
    const { assetId } = await owner.mutation(api.assets.create, {
      environmentId,
      storageId,
      fileName: "trip.jpg",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const asset = await owner.query(api.assets.get, { assetId });
    expect(asset?.exif?.gps).toEqual({ lat: 52.5200944, lng: 13.41, altitude: 34.5 });
    expect(asset?.storage).toBe("convex");
  });
});

describe("location check before serving", () => {
  async function uploadPhoto(storage: "r2" | "convex" = "r2") {
    const backend = await setup(storage);
    const started = await backend.owner.action(api.assetUploads.start, {
      environmentId: backend.environmentId,
      fileName: "api-photo.jpg",
      contentType: "image/jpeg",
      size: PHOTO.length,
    });
    if (started.method !== "put") throw new Error("expected one PUT");
    await s3.put(started.url, PHOTO, "image/jpeg");
    const { assetId } = await backend.owner.action(api.assetUploads.finish, {
      uploadId: started.uploadId,
    });
    return { ...backend, assetId };
  }

  it("serves an image arriving outside the Studio only once its location is removed", async () => {
    const { t, owner, assetId } = await uploadPhoto();
    const before = await owner.query(api.assets.get, { assetId });
    expect(before).toMatchObject({ locationCheck: "pending", url: null, publicUrl: null });
    expect(await t.query(internal.assetFiles.publicFile, { assetId })).toEqual({
      kind: "withheld",
      failed: false,
    });
    expect(
      await t.run(async (ctx) =>
        assetFileUrl(ctx, await rowOf(ctx, assetId), { publicRead: false }),
      ),
    ).toBeNull();
    const signed = new URL((await owner.mutation(api.assets.createSignedUrl, { assetId })).url);
    expect(
      await t.query(internal.assetFiles.signedFile, {
        assetId,
        expires: signed.searchParams.get("exp") ?? "",
        sig: signed.searchParams.get("sig") ?? "",
        transform: "",
        now: Date.now(),
      }),
    ).toEqual({ kind: "withheld", failed: false });

    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const after = await owner.query(api.assets.get, { assetId });
    expect(after?.locationCheck).toBeUndefined();
    expect(after?.url).toBeTruthy();
    expect(after?.publicUrl).toBeTruthy();
    const file = await t.query(internal.assetFiles.publicFile, { assetId });
    if (file?.kind !== "file") throw new Error("expected the file");
    const served = new Uint8Array(await (await fetch(file.url)).arrayBuffer());
    expect(readExif(served)?.gps).toBeUndefined();
  });

  it("keeps the file unserved, with the reason, when the check fails", async () => {
    const { t, owner, assetId } = await uploadPhoto();
    // The object vanishes before the check reads it.
    s3.objects.clear();
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const asset = await owner.query(api.assets.get, { assetId });
    expect(asset).toMatchObject({ locationCheck: "failed", url: null, publicUrl: null });
    expect(asset?.locationCheckError).toMatch(/couldn't be read/);
    expect(await t.query(internal.assetFiles.publicFile, { assetId })).toEqual({
      kind: "withheld",
      failed: true,
    });
  });

  it("holds back Convex storage images too, but not other files or kept locations", async () => {
    const { t, owner, projectId, environmentId } = await setup("convex");
    const store = (bytes: Uint8Array<ArrayBuffer>, type: string) =>
      t.run((ctx) => ctx.storage.store(new Blob([bytes], { type })));
    const photo = await owner.mutation(api.assets.create, {
      environmentId,
      storageId: await store(PHOTO, "image/jpeg"),
      fileName: "a.jpg",
    });
    expect((await owner.query(api.assets.get, { assetId: photo.assetId }))?.url).toBeNull();
    const pdf = await owner.mutation(api.assets.create, {
      environmentId,
      storageId: await store(fileOf(50), "application/pdf"),
      fileName: "a.pdf",
    });
    expect((await owner.query(api.assets.get, { assetId: pdf.assetId }))?.url).toBeTruthy();
    await owner.mutation(api.assetSettings.setKeepLocation, { projectId, keepLocation: true });
    const kept = await owner.mutation(api.assets.create, {
      environmentId,
      storageId: await store(fileOf(60), "image/png"),
      fileName: "b.png",
    });
    expect((await owner.query(api.assets.get, { assetId: kept.assetId }))?.url).toBeTruthy();
  });
});

describe("transform source cap", () => {
  it("serves the original, or refuses, for images over the limits", async () => {
    const { t, owner, environmentId } = await setup("convex");
    vi.stubEnv("IMGPROXY_URL", "https://img.example.com");
    vi.stubEnv("IMGPROXY_KEY", "00");
    vi.stubEnv("IMGPROXY_SALT", "00");
    vi.stubEnv("TESSERA_TRANSFORM_MAX_MEGAPIXELS", "20");
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob([fileOf(100)], { type: "image/png" })),
    );
    const { assetId } = await owner.mutation(api.assets.create, {
      environmentId,
      storageId,
      fileName: "a.png",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const urlFor = async (width: number, height: number) => {
      await t.run(async (ctx) => await ctx.db.patch(assetId, { width, height }));
      return await t.run(async (ctx) => {
        const asset = await rowOf(ctx, assetId);
        return await assetFileUrl(ctx, asset, { publicRead: true, transform: { width: 400 } });
      });
    };
    expect(await urlFor(4000, 3000)).toMatch(/^https:\/\/img\.example\.com\//);
    const huge = await urlFor(8000, 6000);
    expect(huge).toMatch(/\/assets\/[^/]+\/a\.png$/);
    expect((await owner.query(api.assets.get, { assetId }))?.transformLimit).toBe(
      "The image is 48 megapixels; transforms take originals up to 20",
    );

    // A private image: its signed transform URL serves the original, or is refused.
    await owner.mutation(api.assets.update, { assetId, visibility: "private" });
    const signedFor = async () => {
      const url = await t.run(async (ctx) =>
        signedAssetUrl(ctx, await rowOf(ctx, assetId), { transform: { width: 400 } }),
      );
      const params = new URL(url ?? "").searchParams;
      return await t.query(internal.assetFiles.signedFile, {
        assetId,
        expires: params.get("exp") ?? "",
        sig: params.get("sig") ?? "",
        transform: params.get("t") ?? "",
        now: Date.now(),
      });
    };
    expect(await signedFor()).toMatchObject({
      kind: "file",
      note: "The image is 48 megapixels; transforms take originals up to 20",
    });
    vi.stubEnv("TESSERA_TRANSFORM_OVERSIZE", "refuse");
    expect(await signedFor()).toEqual({
      kind: "refused",
      message: "The image is 48 megapixels; transforms take originals up to 20",
    });
  });

  it("doesn't send images of unknown size, or files no longer images, to imgproxy", async () => {
    const { t, owner, environmentId } = await setup("convex");
    vi.stubEnv("IMGPROXY_URL", "https://img.example.com");
    vi.stubEnv("IMGPROXY_KEY", "00");
    vi.stubEnv("IMGPROXY_SALT", "00");
    // Bytes no image reader knows: the analysis can't read a width and height.
    const storageId = await t.run((ctx) =>
      ctx.storage.store(new Blob([fileOf(100)], { type: "image/png" })),
    );
    const { assetId } = await owner.mutation(api.assets.create, {
      environmentId,
      storageId,
      fileName: "a.png",
    });
    await t.finishAllScheduledFunctions(vi.runAllTimers);
    const row = await t.run(async (ctx) => await rowOf(ctx, assetId));
    expect(row.width).toBeUndefined();
    const publicUrl = await t.run(async (ctx) =>
      assetFileUrl(ctx, await rowOf(ctx, assetId), { publicRead: true, transform: { width: 400 } }),
    );
    expect(publicUrl).toMatch(/\/assets\/[^/]+\/a\.png$/);

    await owner.mutation(api.assets.update, { assetId, visibility: "private" });
    const signed = async () => {
      const url = await t.run(async (ctx) =>
        signedAssetUrl(ctx, await rowOf(ctx, assetId), { transform: { width: 400 } }),
      );
      const params = new URL(url ?? "").searchParams;
      return await t.query(internal.assetFiles.signedFile, {
        assetId,
        expires: params.get("exp") ?? "",
        sig: params.get("sig") ?? "",
        transform: params.get("t") ?? "",
        now: Date.now(),
      });
    };
    expect(await signed()).toMatchObject({ kind: "file" });

    // Measured, it transforms; once its file is a video, the same signed transform doesn't.
    await t.run(async (ctx) => await ctx.db.patch(assetId, { width: 640, height: 480 }));
    expect(await signed()).toMatchObject({
      kind: "redirect",
      url: expect.stringMatching(/^https:\/\/img\.example\.com\//),
    });
    await t.run(
      async (ctx) =>
        await ctx.db.patch(assetId, { kind: "video", mimeType: "video/mp4", size: 4 * 1024 * MiB }),
    );
    expect(await signed()).toMatchObject({ kind: "file" });
  });
});
