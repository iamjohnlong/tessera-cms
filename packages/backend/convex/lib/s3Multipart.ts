import { objectUrl, type S3Target, signRequest } from "./sigv4";

/**
 * S3 multipart uploads with plain `fetch` and SigV4 (lib/sigv4.ts), for R2 and other
 * S3-compatible buckets (AST-01, docs/ASSETS.md). The AWS SDK's XML parser needs `DOMParser`,
 * which Convex's runtime doesn't have, so the calls whose answers are XML (start, list,
 * complete, copy) are made here; the R2 component and presigned URLs cover the rest.
 */

/** The bucket of the R2 component's settings: path-style for IP endpoints, as the SDK does. */
export function r2Target(): S3Target {
  const endpoint = process.env.R2_ENDPOINT ?? "";
  const host = URL.canParse(endpoint) ? new URL(endpoint).hostname : "";
  return {
    endpoint,
    region: "auto",
    bucket: process.env.R2_BUCKET ?? "",
    pathStyle:
      process.env.R2_FORCE_PATH_STYLE === "true" ||
      /^\d+\.\d+\.\d+\.\d+$/.test(host) ||
      host.startsWith("["),
    credentials: {
      accessKeyId: process.env.R2_ACCESS_KEY_ID ?? "",
      secretAccessKey: process.env.R2_SECRET_ACCESS_KEY ?? "",
    },
  };
}

const tag = (xml: string, name: string) => new RegExp(`<${name}>([^<]*)</${name}>`).exec(xml)?.[1];

const unescapeXml = (text: string) =>
  text
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");

/** An S3 error answer as an Error named by its code (`NoSuchUpload`…). */
function s3Error(status: number, xml: string): Error {
  const code = tag(xml, "Code");
  const message = tag(xml, "Message");
  return Object.assign(
    new Error(
      `Storage answered ${status}${code ? ` ${code}` : ""}${message ? `: ${message}` : ""}`,
    ),
    { name: code ?? "S3Error" },
  );
}

/** Sends one signed request; returns the answer's text, or throws S3's error. */
async function send(
  method: string,
  key: string,
  query: Record<string, string>,
  options: { body?: Uint8Array<ArrayBuffer>; headers?: Record<string, string> } = {},
): Promise<{ text: string; headers: Headers }> {
  const target = r2Target();
  const url = new URL(objectUrl(target, key));
  for (const [name, value] of Object.entries(query)) url.searchParams.set(name, value);
  const headers = await signRequest({
    method,
    url: url.toString(),
    ...(options.headers ? { headers: options.headers } : {}),
    body: options.body,
    region: target.region,
    service: "s3",
    credentials: target.credentials,
  });
  // `host` is set by fetch itself.
  const { host: _host, ...sent } = headers;
  const response = await fetch(url, {
    method,
    headers: sent,
    ...(options.body ? { body: options.body } : {}),
    signal: AbortSignal.timeout(120_000),
  });
  const text = await response.text();
  // CompleteMultipartUpload and UploadPartCopy can fail with a 200 and an error body.
  if (!response.ok || /<Error>/.test(text)) throw s3Error(response.status, text);
  return { text, headers: response.headers };
}

/** Starts a multipart upload; returns its id. */
export async function createMultipartUpload(key: string, contentType: string): Promise<string> {
  const { text } = await send(
    "POST",
    key,
    { uploads: "" },
    { headers: { "content-type": contentType } },
  );
  const uploadId = tag(text, "UploadId");
  if (!uploadId) throw new Error("The bucket didn't start the upload");
  return unescapeXml(uploadId);
}

/** The parts a multipart upload has, by number (every page of them). */
export async function listUploadParts(
  key: string,
  uploadId: string,
): Promise<{ partNumber: number; etag: string; size: number }[]> {
  const parts: { partNumber: number; etag: string; size: number }[] = [];
  let marker: string | undefined;
  for (;;) {
    const { text } = await send("GET", key, {
      uploadId,
      ...(marker ? { "part-number-marker": marker } : {}),
    });
    for (const part of text.match(/<Part>[\s\S]*?<\/Part>/g) ?? []) {
      parts.push({
        partNumber: Number(tag(part, "PartNumber")),
        etag: unescapeXml(tag(part, "ETag") ?? ""),
        size: Number(tag(part, "Size")),
      });
    }
    const next = tag(text, "NextPartNumberMarker");
    if (tag(text, "IsTruncated") !== "true" || !next) break;
    marker = next;
  }
  return parts.sort((a, b) => a.partNumber - b.partNumber);
}

const escapeXml = (text: string) =>
  text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");

export async function completeMultipartUpload(
  key: string,
  uploadId: string,
  parts: readonly { partNumber: number; etag: string }[],
): Promise<void> {
  const body = `<CompleteMultipartUpload>${parts
    .map(
      (part) =>
        `<Part><PartNumber>${part.partNumber}</PartNumber><ETag>${escapeXml(part.etag)}</ETag></Part>`,
    )
    .join("")}</CompleteMultipartUpload>`;
  await send(
    "POST",
    key,
    { uploadId },
    {
      body: new TextEncoder().encode(body),
      headers: { "content-type": "application/xml" },
    },
  );
}

export async function abortMultipartUpload(key: string, uploadId: string): Promise<void> {
  await send("DELETE", key, { uploadId });
}

/** Uploads one part from the server; returns its ETag. */
export async function uploadPart(
  key: string,
  uploadId: string,
  partNumber: number,
  body: Uint8Array<ArrayBuffer>,
): Promise<string> {
  const { headers } = await send(
    "PUT",
    key,
    { partNumber: String(partNumber), uploadId },
    { body },
  );
  return headers.get("etag") ?? "";
}

/** Copies a whole object of the bucket (up to 5 GB, S3's CopyObject limit) to `key`. */
export async function copyObject(sourceKey: string, key: string): Promise<void> {
  const target = r2Target();
  await send(
    "PUT",
    key,
    {},
    {
      headers: {
        "x-amz-copy-source": `/${target.bucket}/${sourceKey.split("/").map(encodeURIComponent).join("/")}`,
      },
    },
  );
}

/** Copies a byte range of another object of the bucket into a part; returns its ETag. */
export async function uploadPartCopy(
  key: string,
  uploadId: string,
  partNumber: number,
  source: { key: string; start: number; end: number },
): Promise<string> {
  const target = r2Target();
  const { text } = await send(
    "PUT",
    key,
    { partNumber: String(partNumber), uploadId },
    {
      headers: {
        "x-amz-copy-source": `/${target.bucket}/${source.key.split("/").map(encodeURIComponent).join("/")}`,
        "x-amz-copy-source-range": `bytes=${source.start}-${source.end}`,
      },
    },
  );
  return unescapeXml(tag(text, "ETag") ?? "");
}
