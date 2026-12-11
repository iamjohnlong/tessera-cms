"use node";

import { v } from "convex/values";
import { internalAction } from "./_generated/server";
import { storedFileV, storeFile } from "./lib/assetStorage";
import { resolveHost, send } from "./lib/outboundNet";
import {
  allowPrivateTargets,
  blockedHostReason,
  checkRemoteUrl,
  isIpLiteral,
  RemoteFetchError,
  refused,
} from "./lib/remoteFetch";

/**
 * Every outbound request to an address someone typed goes through here (lib/remoteFetch.ts,
 * docs/SECURITY.md "Outbound requests"). Each hop: the URL is checked, its host name resolved,
 * every address it resolves to checked, and the connection made to the checked address.
 */

const MAX_REDIRECTS = 3;

export interface GuardedRequest {
  url: string;
  method: string;
  headers: { name: string; value: string }[];
  body?: string | ArrayBuffer;
  timeoutMs: number;
  maxBytes: number;
  followRedirects: boolean;
  truncate: boolean;
}

export interface GuardedResponse {
  status: number;
  url: string;
  contentType: string | null;
  body: Uint8Array<ArrayBuffer>;
}

/** The address to connect to for `hostname`: itself when it's an address, else its checked lookup. */
async function vettedAddress(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "");
  if (isIpLiteral(host)) return { address: host, family: host.includes(":") ? 6 : 4 };
  let answers: { address: string; family: number }[];
  try {
    answers = await resolveHost(host);
  } catch (error) {
    throw new RemoteFetchError(
      "REMOTE_UNREACHABLE",
      `Couldn't resolve ${host}: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  const [first] = answers;
  if (!first) throw new RemoteFetchError("REMOTE_UNREACHABLE", `${host} has no address`);
  if (!allowPrivateTargets()) {
    for (const { address } of answers) {
      if (blockedHostReason(address))
        throw refused(`${host} resolves to ${address}, a private address`);
    }
  }
  return first;
}

/** Reads at most `maxBytes` of a body: past it, throws REMOTE_TOO_LARGE or (truncate) stops. */
async function readCapped(
  response: Response,
  maxBytes: number,
  truncate: boolean,
): Promise<Uint8Array<ArrayBuffer>> {
  const tooLarge = () =>
    new RemoteFetchError("REMOTE_TOO_LARGE", `The response is over ${maxBytes} bytes`);
  const declared = Number(response.headers.get("Content-Length") ?? "");
  if (!truncate && Number.isFinite(declared) && declared > maxBytes) throw tooLarge();
  if (!response.body) return new Uint8Array(0);
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (size + value.byteLength > maxBytes) {
      await reader.cancel();
      if (!truncate) throw tooLarge();
      chunks.push(value.subarray(0, maxBytes - size));
      size = maxBytes;
      break;
    }
    chunks.push(value);
    size += value.byteLength;
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/**
 * Makes the request with the checks; redirects (when followed) are re-checked hop by hop. Throws
 * RemoteFetchError for every refusal, timeout, network failure or oversized body.
 */
export async function guardedFetch(request: GuardedRequest): Promise<GuardedResponse> {
  const signal = AbortSignal.timeout(request.timeoutMs);
  const headers = Object.fromEntries(request.headers.map(({ name, value }) => [name, value]));
  let target = checkRemoteUrl(request.url);
  let method = request.method;
  let body = request.body;
  try {
    for (let hop = 0; ; hop++) {
      const pinned = await vettedAddress(target.hostname);
      const response = await send(
        target,
        { method, headers, ...(body === undefined ? {} : { body }), signal },
        pinned,
      );
      const location = response.headers.get("Location");
      if (request.followRedirects && response.status >= 300 && response.status < 400 && location) {
        await response.body?.cancel();
        if (hop >= MAX_REDIRECTS) {
          throw new RemoteFetchError("REMOTE_UNREACHABLE", "Too many redirects");
        }
        target = checkRemoteUrl(new URL(location, target).toString());
        // 303 (and 301/302 for POST, as browsers do) turn into a GET without a body.
        if (response.status === 303 || (method === "POST" && response.status < 307)) {
          method = "GET";
          body = undefined;
        }
        continue;
      }
      return {
        status: response.status,
        url: target.toString(),
        contentType: response.headers.get("Content-Type"),
        body: await readCapped(response, request.maxBytes, request.truncate),
      };
    }
  } catch (error) {
    if (error instanceof RemoteFetchError) throw error;
    if (signal.aborted) {
      throw new RemoteFetchError(
        "REMOTE_TIMEOUT",
        `The address didn't answer within ${request.timeoutMs} ms`,
      );
    }
    throw new RemoteFetchError(
      "REMOTE_UNREACHABLE",
      `Couldn't reach the address: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
}

const failureV = v.object({ ok: v.literal(false), code: v.string(), message: v.string() });

const failure = (error: unknown) => {
  if (error instanceof RemoteFetchError) {
    return { ok: false as const, code: error.code, message: error.message };
  }
  throw error;
};

/**
 * The `request` action's work: a guarded request whose body comes back as text, failures as
 * values (a thrown error loses its code crossing `runAction`).
 */
export async function guardedText(request: GuardedRequest) {
  try {
    const { body, ...response } = await guardedFetch(request);
    return { ok: true as const, ...response, text: new TextDecoder().decode(body) };
  } catch (error) {
    return failure(error);
  }
}

/** A guarded request whose body comes back as text (lib/remoteFetch.ts `safeFetch`). */
export const request = internalAction({
  args: {
    url: v.string(),
    method: v.string(),
    headers: v.array(v.object({ name: v.string(), value: v.string() })),
    body: v.optional(v.string()),
    timeoutMs: v.number(),
    maxBytes: v.number(),
    followRedirects: v.boolean(),
    truncate: v.boolean(),
  },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      status: v.number(),
      url: v.string(),
      contentType: v.union(v.string(), v.null()),
      text: v.string(),
    }),
    failureV,
  ),
  handler: (_ctx, args) => guardedText(args),
});

/**
 * Checks a URL and the addresses its host resolves to now, without requesting it: for callers
 * that send through their own signed client (warehouse exports, lib/sigv4.ts), right before
 * each request.
 */
export const vet = internalAction({
  args: { url: v.string() },
  returns: v.union(v.object({ ok: v.literal(true) }), failureV),
  handler: async (_ctx, { url }) => {
    try {
      await vettedAddress(checkRemoteUrl(url).hostname);
      return { ok: true as const };
    } catch (error) {
      return failure(error);
    }
  },
});

/**
 * Downloads a file through the guard and stores it in the deployment's storage (assets.ts
 * `importFromUrl`, MCP `upload_from_url`); the bytes never cross a function boundary, so files
 * up to `maxBytes` (Convex storage's limit) fit.
 */
export const download = internalAction({
  args: { url: v.string(), maxBytes: v.number(), timeoutMs: v.number(), fileName: v.string() },
  returns: v.union(
    v.object({
      ok: v.literal(true),
      status: v.number(),
      url: v.string(),
      contentType: v.string(),
      file: v.union(storedFileV, v.null()),
    }),
    failureV,
  ),
  handler: async (ctx, args) => {
    try {
      const response = await guardedFetch({
        url: args.url,
        method: "GET",
        headers: [],
        timeoutMs: args.timeoutMs,
        maxBytes: args.maxBytes,
        followRedirects: true,
        truncate: false,
      });
      const contentType = response.contentType ?? "application/octet-stream";
      const ok = response.status >= 200 && response.status < 300;
      return {
        ok: true as const,
        status: response.status,
        url: response.url,
        contentType,
        file: ok
          ? await storeFile(ctx, response.body, { fileName: args.fileName, contentType })
          : null,
      };
    } catch (error) {
      return failure(error);
    }
  },
});
