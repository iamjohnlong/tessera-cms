/**
 * IP allowlists of API tokens (SEC-05): a list of IPv4 and IPv6 addresses and CIDR ranges a
 * token may be used from. An empty list allows every address. Entries are stored normalized
 * (`10.0.0.0/8`, `2001:db8::/32`); a bare address is a range of one (`/32`, `/128`).
 */

/** The most entries one token's allowlist may hold. */
export const MAX_IP_ALLOWLIST = 100;

export interface IpAddress {
  version: 4 | 6;
  /** 4 bytes for IPv4, 16 for IPv6. */
  bytes: Uint8Array;
}

export interface IpRange extends IpAddress {
  /** How many leading bits are fixed: 0–32 for IPv4, 0–128 for IPv6. */
  prefix: number;
}

function parseIpv4(text: string): Uint8Array | null {
  const parts = text.split(".");
  if (parts.length !== 4) return null;
  const bytes = new Uint8Array(4);
  for (const [index, part] of parts.entries()) {
    // Decimal only, without leading zeros (which some parsers read as octal).
    if (!/^(0|[1-9][0-9]{0,2})$/.test(part)) return null;
    const value = Number(part);
    if (value > 255) return null;
    bytes[index] = value;
  }
  return bytes;
}

function parseIpv6(text: string): Uint8Array | null {
  const halves = text.split("::");
  if (halves.length > 2) return null;
  const groupsOf = (half: string | undefined): string[] | null => {
    if (half === undefined || half === "") return [];
    const groups = half.split(":");
    return groups.every((group) => group !== "") ? groups : null;
  };
  const head = groupsOf(halves[0]);
  const tail = groupsOf(halves[1]);
  if (!head || !tail) return null;
  const words: number[] = [];
  const all = [...head, ...tail];
  // An IPv4 tail (`::ffff:192.0.2.1`) is the last two 16-bit groups.
  const last = all.at(-1);
  let ipv4Tail: Uint8Array | null = null;
  if (last?.includes(".")) {
    ipv4Tail = parseIpv4(last);
    if (!ipv4Tail) return null;
    if (tail.length > 0) tail.pop();
    else head.pop();
  }
  for (const group of [...head, ...tail]) {
    if (!/^[0-9a-fA-F]{1,4}$/.test(group)) return null;
  }
  const given = head.length + tail.length + (ipv4Tail ? 2 : 0);
  const compressed = halves.length === 2;
  if (compressed ? given > 7 : given !== 8) return null;
  words.push(...head.map((group) => Number.parseInt(group, 16)));
  if (compressed) for (let i = given; i < 8; i++) words.push(0);
  words.push(...tail.map((group) => Number.parseInt(group, 16)));
  const bytes = new Uint8Array(16);
  for (const [index, word] of words.entries()) {
    bytes[index * 2] = word >> 8;
    bytes[index * 2 + 1] = word & 0xff;
  }
  if (ipv4Tail) bytes.set(ipv4Tail, 12);
  return bytes;
}

/**
 * An IPv4 or IPv6 address, or null. A zone (`fe80::1%eth0`) and brackets (`[::1]`) are
 * dropped. With `unmap`, an IPv4-mapped IPv6 address (`::ffff:192.0.2.1`, how dual-stack
 * servers report IPv4 clients) is read as the IPv4 address.
 */
export function parseIp(text: string, options: { unmap?: boolean } = {}): IpAddress | null {
  let value = text.trim();
  if (value.startsWith("[") && value.endsWith("]")) value = value.slice(1, -1);
  if (value.includes(":")) {
    const bytes = parseIpv6(value.split("%")[0] ?? "");
    if (!bytes) return null;
    // IPv4-mapped: ten zero bytes, then 0xffff, then the IPv4 address.
    const mapped =
      bytes.subarray(0, 10).every((byte) => byte === 0) && bytes[10] === 0xff && bytes[11] === 0xff;
    if (options.unmap && mapped) return { version: 4, bytes: bytes.slice(12) };
    return { version: 6, bytes };
  }
  const bytes = parseIpv4(value);
  return bytes ? { version: 4, bytes } : null;
}

/** A range in CIDR notation (`10.0.0.0/8`, `2001:db8::/32`) or a single address, or null. */
export function parseIpRange(text: string): IpRange | null {
  const [address, prefixText, ...rest] = text.trim().split("/");
  if (address === undefined || rest.length > 0) return null;
  const ip = parseIp(address);
  if (!ip) return null;
  const bits = ip.bytes.length * 8;
  if (prefixText === undefined) return { ...ip, prefix: bits };
  if (!/^(0|[1-9][0-9]{0,2})$/.test(prefixText)) return null;
  const prefix = Number(prefixText);
  if (prefix > bits) return null;
  // The address bits past the prefix don't matter: keep them zero, so equal ranges compare equal.
  const bytes = ip.bytes.slice();
  for (let bit = prefix; bit < bits; bit++) {
    bytes[bit >> 3] = (bytes[bit >> 3] ?? 0) & ~(0x80 >> (bit & 7));
  }
  return { version: ip.version, bytes, prefix };
}

function formatIpv6(bytes: Uint8Array): string {
  const words = Array.from(
    { length: 8 },
    (_, i) => ((bytes[i * 2] ?? 0) << 8) | (bytes[i * 2 + 1] ?? 0),
  );
  // RFC 5952: compress the longest run of two or more zero groups, the first one on a tie.
  let bestStart = -1;
  let bestLength = 1;
  for (let start = 0; start < 8; ) {
    if (words[start] !== 0) {
      start++;
      continue;
    }
    let end = start;
    while (end < 8 && words[end] === 0) end++;
    if (end - start > bestLength) {
      bestStart = start;
      bestLength = end - start;
    }
    start = end;
  }
  const hex = (list: number[]) => list.map((word) => word.toString(16)).join(":");
  if (bestStart < 0) return hex(words);
  return `${hex(words.slice(0, bestStart))}::${hex(words.slice(bestStart + bestLength))}`;
}

/** The address as text: dotted IPv4, or RFC 5952 IPv6. */
export function formatIp(ip: IpAddress): string {
  return ip.version === 4 ? Array.from(ip.bytes).join(".") : formatIpv6(ip.bytes);
}

/** The range as stored: `address/prefix`. */
export const formatIpRange = (range: IpRange) => `${formatIp(range)}/${range.prefix}`;

/** Whether the first `prefix` bits of `a` and `b` agree. */
function samePrefix(a: Uint8Array, b: Uint8Array, prefix: number): boolean {
  for (let bit = 0; bit < prefix; bit++) {
    const mask = 0x80 >> (bit & 7);
    if (((a[bit >> 3] ?? 0) & mask) !== ((b[bit >> 3] ?? 0) & mask)) return false;
  }
  return true;
}

export function ipInRange(ip: IpAddress, range: IpRange): boolean {
  return ip.version === range.version && samePrefix(ip.bytes, range.bytes, range.prefix);
}

/** Whether every address of `inner` is in `outer`. */
export function rangeWithin(inner: IpRange, outer: IpRange): boolean {
  return (
    inner.version === outer.version &&
    inner.prefix >= outer.prefix &&
    samePrefix(inner.bytes, outer.bytes, outer.prefix)
  );
}

/**
 * The entries normalized, without duplicates, in their order; or the ones that aren't an
 * address or CIDR range. Blank entries are skipped.
 */
export function normalizeIpAllowlist(
  entries: readonly string[],
): { ok: true; list: string[] } | { ok: false; invalid: string[] } {
  const list: string[] = [];
  const invalid: string[] = [];
  for (const entry of entries) {
    if (!entry.trim()) continue;
    const range = parseIpRange(entry);
    if (!range) invalid.push(entry.trim());
    else {
      const text = formatIpRange(range);
      if (!list.includes(text)) list.push(text);
    }
  }
  return invalid.length > 0 ? { ok: false, invalid } : { ok: true, list };
}

const rangesOf = (list: readonly string[]) =>
  list.map(parseIpRange).filter((range): range is IpRange => range !== null);

/**
 * Whether a request from `ip` may use a token with this allowlist: always with an empty list,
 * never from an unknown or unreadable address otherwise. IPv4 clients reported as IPv4-mapped
 * IPv6 match IPv4 ranges.
 */
export function ipAllowed(
  ip: string | null | undefined,
  allowlist: readonly string[] | undefined,
): boolean {
  if (!allowlist || allowlist.length === 0) return true;
  const address = ip ? parseIp(ip, { unmap: true }) : null;
  if (!address) return false;
  return rangesOf(allowlist).some((range) => ipInRange(address, range));
}

/** Whether every range of `inner` lies inside some range of `outer`. */
export function allowlistWithin(inner: readonly string[], outer: readonly string[]): boolean {
  const outerRanges = rangesOf(outer);
  return rangesOf(inner).every((range) =>
    outerRanges.some((candidate) => rangeWithin(range, candidate)),
  );
}
