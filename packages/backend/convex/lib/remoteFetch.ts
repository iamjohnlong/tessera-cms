/**
 * Fetching from remote sources safely (docs/REMOTE-CONTENT.md, "Security"): only http(s), no
 * private, loopback or link-local addresses (unless `TESSERA_REMOTE_ALLOW_PRIVATE=1`, for local
 * development), redirects followed by hand and checked the same way, a timeout, and a cap on the
 * response size. Host names are checked as written: a public name that resolves to a private
 * address (DNS rebinding) isn't caught here, so run the deployment where private networks are
 * firewalled from it.
 */

export class RemoteFetchError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const MAX_REDIRECTS = 3;

/** Whether private targets are allowed (local development against a mock server). */
export const allowPrivateTargets = () => process.env.TESSERA_REMOTE_ALLOW_PRIVATE === "1";

/** The largest response read, in bytes: `TESSERA_REMOTE_MAX_BYTES`, 1 MB by default. */
export function maxResponseBytes(): number {
  const value = Number(process.env.TESSERA_REMOTE_MAX_BYTES ?? "");
  return Number.isInteger(value) && value > 0 ? value : 1_000_000;
}

const PRIVATE_SUFFIXES = [".localhost", ".local", ".internal", ".home.arpa"];

/** IPv4 ranges that aren't public: [network as a 32-bit number, prefix length]. */
const PRIVATE_V4: readonly [number, number][] = [
  [0x00000000, 8], // 0.0.0.0/8 "this network"
  [0x0a000000, 8], // 10/8
  [0x64400000, 10], // 100.64/10 carrier-grade NAT
  [0x7f000000, 8], // 127/8 loopback
  [0xa9fe0000, 16], // 169.254/16 link-local (cloud metadata)
  [0xac100000, 12], // 172.16/12
  [0xc0000000, 24], // 192.0.0/24
  [0xc0a80000, 16], // 192.168/16
  [0xc6120000, 15], // 198.18/15 benchmarking
  [0xe0000000, 3], // 224/3 multicast and reserved
];

function ipv4Number(host: string): number | undefined {
  const parts = host.split(".");
  if (parts.length !== 4 || !parts.every((part) => /^\d{1,3}$/.test(part))) return undefined;
  const octets = parts.map(Number);
  if (octets.some((octet) => octet > 255)) return undefined;
  return octets.reduce((value, octet) => value * 256 + octet, 0);
}

const privateIpv4 = (address: number) =>
  PRIVATE_V4.some(([network, bits]) => address >= network && address < network + 2 ** (32 - bits));

/** Why a host name may not be fetched, or undefined when it may. */
export function blockedHostReason(hostname: string): string | undefined {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (host === "localhost" || PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return `${host} is a local name`;
  }
  const v4 = ipv4Number(host);
  if (v4 !== undefined) return privateIpv4(v4) ? `${host} is a private address` : undefined;
  if (host.includes(":")) {
    // IPv4-mapped (`::ffff:7f00:1`, as URL normalizes `::ffff:127.0.0.1`) checks the IPv4 part.
    const mapped = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
    if (mapped?.[1] && mapped[2]) {
      const address = Number.parseInt(mapped[1], 16) * 65536 + Number.parseInt(mapped[2], 16);
      return privateIpv4(address) ? `${host} is a private address` : undefined;
    }
    const first = Number.parseInt(host.split(":")[0] || "0", 16);
    const isPrivate =
      host === "::" ||
      host === "::1" ||
      (first & 0xfe00) === 0xfc00 || // fc00::/7 unique local
      (first & 0xffc0) === 0xfe80 || // fe80::/10 link-local
      (first & 0xff00) === 0xff00; // ff00::/8 multicast
    return isPrivate ? `${host} is a private address` : undefined;
  }
  return undefined;
}

/** The URL, once it's an http(s) URL to an allowed host; throws REMOTE_URL_REFUSED otherwise. */
export function checkRemoteUrl(text: string): URL {
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    throw new RemoteFetchError("REMOTE_URL_REFUSED", `"${text}" isn't a URL`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new RemoteFetchError("REMOTE_URL_REFUSED", "Remote sources must use http or https");
  }
  if (url.username || url.password) {
    throw new RemoteFetchError("REMOTE_URL_REFUSED", "Put credentials in a header, not in the URL");
  }
  const reason = allowPrivateTargets() ? undefined : blockedHostReason(url.hostname);
  if (reason) {
    throw new RemoteFetchError(
      "REMOTE_URL_REFUSED",
      `Refused: ${reason}. Set TESSERA_REMOTE_ALLOW_PRIVATE=1 on the deployment for local development`,
    );
  }
  return url;
}

export interface FetchedResponse {
  status: number;
  text: string;
  url: string;
}

/** Reads at most `maxBytes` of a body; throws REMOTE_TOO_LARGE past it. */
async function readCapped(response: Response, maxBytes: number): Promise<string> {
  const declared = Number(response.headers.get("Content-Length") ?? "");
  if (Number.isFinite(declared) && declared > maxBytes) {
    throw new RemoteFetchError("REMOTE_TOO_LARGE", `The response is over ${maxBytes} bytes`);
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > maxBytes) {
      await reader.cancel();
      throw new RemoteFetchError("REMOTE_TOO_LARGE", `The response is over ${maxBytes} bytes`);
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

/**
 * Fetches `url` with the SSRF checks: redirects are followed by hand (at most 3), each target
 * checked like the first; the whole exchange times out after `timeoutMs`.
 */
export async function safeFetch(
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  options: { timeoutMs: number; maxBytes?: number },
): Promise<FetchedResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs);
  let target = checkRemoteUrl(url);
  let request = init;
  try {
    for (let hop = 0; ; hop++) {
      let response: Response;
      try {
        response = await fetch(target, {
          method: request.method,
          headers: request.headers,
          ...(request.body === undefined ? {} : { body: request.body }),
          redirect: "manual",
          signal: controller.signal,
        });
      } catch (error) {
        if (controller.signal.aborted) {
          throw new RemoteFetchError(
            "REMOTE_TIMEOUT",
            `The source didn't answer within ${options.timeoutMs} ms`,
          );
        }
        throw new RemoteFetchError(
          "REMOTE_UNREACHABLE",
          `Couldn't reach the source: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
      const location = response.headers.get("Location");
      if (response.status >= 300 && response.status < 400 && location) {
        if (hop >= MAX_REDIRECTS) {
          throw new RemoteFetchError("REMOTE_UNREACHABLE", "Too many redirects");
        }
        await response.body?.cancel();
        target = checkRemoteUrl(new URL(location, target).toString());
        // 303 (and 301/302 for POST, as browsers do) turn into a GET without a body.
        if (response.status === 303 || (request.method === "POST" && response.status < 307)) {
          const { body: _body, ...rest } = request;
          request = { ...rest, method: "GET" };
        }
        continue;
      }
      const text = await readCapped(response, options.maxBytes ?? maxResponseBytes());
      return { status: response.status, text, url: target.toString() };
    }
  } catch (error) {
    if (error instanceof RemoteFetchError) throw error;
    if (controller.signal.aborted) {
      throw new RemoteFetchError(
        "REMOTE_TIMEOUT",
        `The source didn't answer within ${options.timeoutMs} ms`,
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
  }
}
