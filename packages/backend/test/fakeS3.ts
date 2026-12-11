import {
  AbortMultipartUploadCommand,
  CompleteMultipartUploadCommand,
  CreateMultipartUploadCommand,
  DeleteObjectCommand,
  HeadObjectCommand,
  ListPartsCommand,
  PutObjectCommand,
  S3Client,
  UploadPartCommand,
  UploadPartCopyCommand,
} from "@aws-sdk/client-s3";
import { vi } from "vitest";

/**
 * An in-memory S3 bucket for tests of R2 storage (lib/assetStorage.ts): the R2 component's and
 * Tessera's S3 commands go to `S3Client.prototype.send`, and presigned URLs (GET with Range,
 * PUT of objects and parts) to `fetch`. Both are stubbed; other fetches go through.
 */

export const FAKE_R2_ENV = {
  R2_BUCKET: "tessera-test",
  R2_ENDPOINT: "http://127.0.0.1:9000",
  R2_ACCESS_KEY_ID: "test-key",
  R2_SECRET_ACCESS_KEY: "test-secret",
};

interface StoredObject {
  bytes: Uint8Array;
  contentType: string;
}

const noSuchUpload = () => Object.assign(new Error("NoSuchUpload"), { name: "NoSuchUpload" });

const concat = (chunks: Uint8Array[]) => {
  const out = new Uint8Array(chunks.reduce((sum, chunk) => sum + chunk.length, 0));
  let at = 0;
  for (const chunk of chunks) {
    out.set(chunk, at);
    at += chunk.length;
  }
  return out;
};

async function bytesOf(body: unknown): Promise<Uint8Array> {
  if (body instanceof Uint8Array) return new Uint8Array(body);
  if (body instanceof Blob) return new Uint8Array(await body.arrayBuffer());
  if (typeof body === "string") return new TextEncoder().encode(body);
  if (body instanceof ArrayBuffer) return new Uint8Array(body);
  throw new Error("Unsupported body");
}

export function fakeS3() {
  const objects = new Map<string, StoredObject>();
  const uploads = new Map<
    string,
    { key: string; contentType: string; parts: Map<number, Uint8Array> }
  >();
  let nextUpload = 1;
  const etag = (bytes: Uint8Array) => `"${bytes.length}-${bytes[0] ?? 0}"`;

  const send = vi
    .spyOn(S3Client.prototype, "send")
    .mockImplementation(async (command: unknown): Promise<unknown> => {
      if (command instanceof PutObjectCommand) {
        const input = command.input;
        objects.set(input.Key ?? "", {
          bytes: await bytesOf(input.Body),
          contentType: input.ContentType ?? "application/octet-stream",
        });
        return {};
      }
      if (command instanceof HeadObjectCommand) {
        const object = objects.get(command.input.Key ?? "");
        if (!object) throw Object.assign(new Error("NotFound"), { name: "NotFound" });
        return {
          ContentLength: object.bytes.length,
          ContentType: object.contentType,
          LastModified: new Date(0),
        };
      }
      if (command instanceof DeleteObjectCommand) {
        objects.delete(command.input.Key ?? "");
        return {};
      }
      if (command instanceof CreateMultipartUploadCommand) {
        const id = `upload-${nextUpload++}`;
        uploads.set(id, {
          key: command.input.Key ?? "",
          contentType: command.input.ContentType ?? "application/octet-stream",
          parts: new Map(),
        });
        return { UploadId: id };
      }
      if (command instanceof UploadPartCommand) {
        const upload = uploads.get(command.input.UploadId ?? "");
        if (!upload) throw noSuchUpload();
        const bytes = await bytesOf(command.input.Body);
        upload.parts.set(command.input.PartNumber ?? 0, bytes);
        return { ETag: etag(bytes) };
      }
      if (command instanceof UploadPartCopyCommand) {
        const upload = uploads.get(command.input.UploadId ?? "");
        if (!upload) throw noSuchUpload();
        const sourceKey = decodeURIComponent(
          (command.input.CopySource ?? "").split("/").slice(1).join("/"),
        );
        const source = objects.get(sourceKey);
        const [start = 0, end = 0] = (command.input.CopySourceRange ?? "")
          .replace("bytes=", "")
          .split("-")
          .map(Number);
        if (!source) throw new Error("NoSuchKey");
        const bytes = source.bytes.slice(start, end + 1);
        upload.parts.set(command.input.PartNumber ?? 0, bytes);
        return { CopyPartResult: { ETag: etag(bytes) } };
      }
      if (command instanceof ListPartsCommand) {
        const upload = uploads.get(command.input.UploadId ?? "");
        if (!upload) throw noSuchUpload();
        return {
          Parts: [...upload.parts]
            .sort(([a], [b]) => a - b)
            .map(([number, bytes]) => ({
              PartNumber: number,
              ETag: etag(bytes),
              Size: bytes.length,
            })),
          IsTruncated: false,
        };
      }
      if (command instanceof CompleteMultipartUploadCommand) {
        const upload = uploads.get(command.input.UploadId ?? "");
        if (!upload) throw noSuchUpload();
        const numbers = (command.input.MultipartUpload?.Parts ?? []).map(
          (part) => part.PartNumber ?? 0,
        );
        objects.set(upload.key, {
          bytes: concat(numbers.map((number) => upload.parts.get(number) ?? new Uint8Array())),
          contentType: upload.contentType,
        });
        uploads.delete(command.input.UploadId ?? "");
        return {};
      }
      if (command instanceof AbortMultipartUploadCommand) {
        if (!uploads.delete(command.input.UploadId ?? "")) throw noSuchUpload();
        return {};
      }
      throw new Error(`fakeS3: unsupported command ${String(command)}`);
    });

  const realFetch = globalThis.fetch;
  const prefix = `${FAKE_R2_ENV.R2_ENDPOINT}/${FAKE_R2_ENV.R2_BUCKET}/`;
  const fetchSpy = vi
    .spyOn(globalThis, "fetch")
    .mockImplementation(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(
        typeof input === "string" ? input : input instanceof URL ? input : input.url,
      );
      if (!url.href.startsWith(prefix)) return await realFetch(input, init);
      const headers = new Headers(init?.headers);
      if (!url.searchParams.get("X-Amz-Signature") && !headers.get("authorization")) {
        return new Response(null, { status: 403 });
      }
      const key = decodeURIComponent(url.pathname.slice(`/${FAKE_R2_ENV.R2_BUCKET}/`.length));
      const method = init?.method ?? "GET";
      const uploadId = url.searchParams.get("uploadId");
      const xml = (body: string, status = 200) =>
        new Response(body, { status, headers: { "Content-Type": "application/xml" } });
      const missing = () => xml("<Error><Code>NoSuchUpload</Code></Error>", 404);
      if (method === "POST" && url.searchParams.has("uploads")) {
        const id = `upload-${nextUpload++}`;
        uploads.set(id, {
          key,
          contentType: headers.get("content-type") ?? "application/octet-stream",
          parts: new Map(),
        });
        return xml(
          `<InitiateMultipartUploadResult><UploadId>${id}</UploadId></InitiateMultipartUploadResult>`,
        );
      }
      if (uploadId) {
        const upload = uploads.get(uploadId);
        if (!upload) return missing();
        if (method === "GET") {
          const parts = [...upload.parts]
            .sort(([a], [b]) => a - b)
            .map(
              ([number, bytes]) =>
                `<Part><PartNumber>${number}</PartNumber><ETag>${etag(bytes)}</ETag><Size>${bytes.length}</Size></Part>`,
            );
          return xml(
            `<ListPartsResult><IsTruncated>false</IsTruncated>${parts.join("")}</ListPartsResult>`,
          );
        }
        if (method === "DELETE") {
          uploads.delete(uploadId);
          return new Response(null, { status: 204 });
        }
        if (method === "POST") {
          const body = new TextDecoder().decode(await bytesOf(init?.body));
          const numbers = [...body.matchAll(/<PartNumber>(\d+)<\/PartNumber>/g)].map((m) =>
            Number(m[1]),
          );
          objects.set(upload.key, {
            bytes: concat(numbers.map((number) => upload.parts.get(number) ?? new Uint8Array())),
            contentType: upload.contentType,
          });
          uploads.delete(uploadId);
          return xml("<CompleteMultipartUploadResult></CompleteMultipartUploadResult>");
        }
        const partNumber = Number(url.searchParams.get("partNumber"));
        const copySource = headers.get("x-amz-copy-source");
        if (copySource) {
          const sourceKey = decodeURIComponent(copySource.split("/").slice(2).join("/"));
          const source = objects.get(sourceKey);
          const [start = 0, end = 0] = (headers.get("x-amz-copy-source-range") ?? "")
            .replace("bytes=", "")
            .split("-")
            .map(Number);
          if (!source) return xml("<Error><Code>NoSuchKey</Code></Error>", 404);
          const bytes = source.bytes.slice(start, end + 1);
          upload.parts.set(partNumber, bytes);
          return xml(`<CopyPartResult><ETag>${etag(bytes)}</ETag></CopyPartResult>`);
        }
        const bytes = await bytesOf(init?.body);
        upload.parts.set(partNumber, bytes);
        return new Response(null, { status: 200, headers: { ETag: etag(bytes) } });
      }
      if (method === "PUT" && headers.get("x-amz-copy-source")) {
        const sourceKey = decodeURIComponent(
          (headers.get("x-amz-copy-source") ?? "").split("/").slice(2).join("/"),
        );
        const source = objects.get(sourceKey);
        if (!source) return xml("<Error><Code>NoSuchKey</Code></Error>", 404);
        objects.set(key, { bytes: source.bytes.slice(), contentType: source.contentType });
        return xml("<CopyObjectResult></CopyObjectResult>");
      }
      if (method === "PUT") {
        // Presigned PUTs that sign their size are refused with another size, as S3 does.
        const signed = url.searchParams.get("X-Amz-SignedHeaders")?.split(";") ?? [];
        const sent = await bytesOf(init?.body);
        const declared = headers.get("content-length");
        if (
          signed.includes("content-length") &&
          declared !== null &&
          Number(declared) !== sent.length
        ) {
          return xml("<Error><Code>SignatureDoesNotMatch</Code></Error>", 403);
        }
        objects.set(key, {
          bytes: sent,
          contentType: headers.get("Content-Type") ?? "application/octet-stream",
        });
        return new Response(null, { status: 200 });
      }
      const object = objects.get(key);
      if (!object) return new Response(null, { status: 404 });
      const range = /bytes=(\d+)-(\d+)/.exec(new Headers(init?.headers).get("Range") ?? "");
      const bytes = range
        ? object.bytes.slice(Number(range[1]), Number(range[2]) + 1)
        : object.bytes;
      return new Response(new Uint8Array(bytes), {
        status: range ? 206 : 200,
        headers: { "Content-Type": object.contentType },
      });
    });

  return {
    objects,
    uploads,
    /** Sends bytes to a presigned URL, as a browser would. */
    put: async (url: string, bytes: Uint8Array, contentType = "application/octet-stream") =>
      await fetch(url, {
        method: "PUT",
        body: new Uint8Array(bytes),
        headers: { "Content-Type": contentType },
      }),
    restore: () => {
      send.mockRestore();
      fetchSpy.mockRestore();
    },
  };
}
