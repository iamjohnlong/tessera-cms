import { internal } from "../_generated/api";
import type { ActionCtx } from "../_generated/server";

/**
 * Outbound requests to addresses someone typed (docs/SECURITY.md, "Outbound requests"): only
 * http(s); no private, loopback, link-local, carrier-grade NAT, unique-local, multicast or NAT64
 * addresses (unless `TESSERA_REMOTE_ALLOW_PRIVATE=1`, for local development); redirects followed
 * by hand and checked the same way; a timeout; and a cap on the response size.
 *
 * Host names are checked against the addresses they resolve to, and the connection goes to the
 * address that was checked (so a second lookup can't answer differently: DNS rebinding). The
 * default Convex runtime can't resolve names, so the request itself runs in a Node action
 * (convex/outbound.ts); `safeFetch` is how any action calls it.
 */

export class RemoteFetchError extends Error {
  constructor(
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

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

/** An IPv6 address as its 8 16-bit groups (a trailing dotted IPv4 included), or undefined. */
function ipv6Groups(host: string): number[] | undefined {
  let text = host.replace(/%.*$/, "");
  const dotted = /^(.*:)(\d{1,3}(?:\.\d{1,3}){3})$/.exec(text);
  if (dotted?.[1] && dotted[2]) {
    const v4 = ipv4Number(dotted[2]);
    if (v4 === undefined) return undefined;
    text = `${dotted[1]}${Math.floor(v4 / 65536).toString(16)}:${(v4 % 65536).toString(16)}`;
  }
  const halves = text.split("::");
  if (halves.length > 2) return undefined;
  const parse = (part: string) =>
    part === ""
      ? []
      : part
          .split(":")
          .map((group) =>
            /^[0-9a-f]{1,4}$/i.test(group) ? Number.parseInt(group, 16) : Number.NaN,
          );
  const head = parse(halves[0] ?? "");
  const tail = halves.length === 2 ? parse(halves[1] ?? "") : [];
  if ([...head, ...tail].some(Number.isNaN)) return undefined;
  if (halves.length === 1) return head.length === 8 ? head : undefined;
  const fill = 8 - head.length - tail.length;
  return fill < 1 ? undefined : [...head, ...new Array<number>(fill).fill(0), ...tail];
}

function privateIpv6(groups: number[]): boolean {
  const [g0 = 0, g1 = 0, g2 = 0, g3 = 0, g4 = 0, g5 = 0, g6 = 0, g7 = 0] = groups;
  const embedded = (high: number, low: number) => privateIpv4(high * 65536 + low);
  if (g0 === 0 && g1 === 0 && g2 === 0 && g3 === 0 && g4 === 0) {
    // ::, ::1, IPv4-mapped (::ffff:a.b.c.d) and IPv4-compatible (::a.b.c.d) addresses.
    if (g5 === 0xffff || g5 === 0) return (g5 === 0 && g6 === 0 && g7 <= 1) || embedded(g6, g7);
  }
  return (
    (g0 === 0x64 && g1 === 0xff9b) || // 64:ff9b::/96 and 64:ff9b:1::/48 NAT64
    (g0 === 0x100 && g1 === 0 && g2 === 0 && g3 === 0) || // 100::/64 discard
    (g0 === 0x2002 && embedded(g1, g2)) || // 6to4 around a private IPv4
    (g0 & 0xfe00) === 0xfc00 || // fc00::/7 unique local
    (g0 & 0xffc0) === 0xfe80 || // fe80::/10 link-local
    (g0 & 0xffc0) === 0xfec0 || // fec0::/10 site-local (deprecated)
    (g0 & 0xff00) === 0xff00 // ff00::/8 multicast
  );
}

/** Whether `host` is an IP address rather than a name. */
export function isIpLiteral(hostname: string): boolean {
  const host = hostname.replace(/^\[|\]$/g, "");
  return ipv4Number(host) !== undefined || ipv6Groups(host) !== undefined;
}

/**
 * Why a host may not be fetched, or undefined when it may. Takes a URL's host name or an
 * address a name resolved to; a name that isn't obviously local passes here and is checked
 * again once resolved (convex/outbound.ts).
 */
export function blockedHostReason(hostname: string): string | undefined {
  // `localhost.` and `x.internal.` are the same names as without the final dot (fully qualified).
  const host = hostname
    .toLowerCase()
    .replace(/^\[|\]$/g, "")
    .replace(/\.+$/, "");
  if (host === "localhost" || PRIVATE_SUFFIXES.some((suffix) => host.endsWith(suffix))) {
    return `${host} is a local name`;
  }
  const v4 = ipv4Number(host);
  if (v4 !== undefined) return privateIpv4(v4) ? `${host} is a private address` : undefined;
  if (host.includes(":")) {
    const groups = ipv6Groups(host);
    return !groups || privateIpv6(groups) ? `${host} is a private address` : undefined;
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
  if (reason) throw refused(reason);
  return url;
}

export const refused = (reason: string) =>
  new RemoteFetchError(
    "REMOTE_URL_REFUSED",
    `Refused: ${reason}. Set TESSERA_REMOTE_ALLOW_PRIVATE=1 on the deployment for local development`,
  );

export interface FetchedResponse {
  status: number;
  text: string;
  url: string;
  contentType: string | null;
}

/** What can make a guarded request: any action's ctx (HTTP actions and agent tools included). */
export type Outbound = Pick<ActionCtx, "runAction">;

export interface FetchOptions {
  timeoutMs: number;
  /** The largest body read; `maxResponseBytes()` by default. */
  maxBytes?: number;
  /** Follow redirects (at most 3, each target checked); otherwise the 3xx itself comes back. */
  followRedirects?: boolean;
  /** Keep the first `maxBytes` of a larger body instead of failing with REMOTE_TOO_LARGE. */
  truncate?: boolean;
}

/**
 * Fetches `url` with the SSRF checks above, in convex/outbound.ts. Throws RemoteFetchError:
 * REMOTE_URL_REFUSED, REMOTE_TIMEOUT, REMOTE_UNREACHABLE or REMOTE_TOO_LARGE.
 */
export async function safeFetch(
  ctx: Outbound,
  url: string,
  init: { method: string; headers: Record<string, string>; body?: string },
  options: FetchOptions,
): Promise<FetchedResponse> {
  const result = await ctx.runAction(internal.outbound.request, {
    url,
    method: init.method,
    headers: Object.entries(init.headers).map(([name, value]) => ({ name, value })),
    ...(init.body === undefined ? {} : { body: init.body }),
    timeoutMs: options.timeoutMs,
    maxBytes: options.maxBytes ?? maxResponseBytes(),
    followRedirects: options.followRedirects ?? true,
    truncate: options.truncate ?? false,
  });
  if (!result.ok) throw new RemoteFetchError(result.code, result.message);
  return {
    status: result.status,
    text: result.text,
    url: result.url,
    contentType: result.contentType,
  };
}
