/**
 * IP allowlists of API tokens (SEC-05): a list of IPv4 and IPv6 addresses and CIDR ranges a
 * token may be used from. An empty list allows every address. Entries are stored normalized
 * (`10.0.0.0/8`, `2001:db8::/32`); a bare address is a range of one (`/32`, `/128`).
 */
/** The most entries one token's allowlist may hold. */
export declare const MAX_IP_ALLOWLIST = 100;
export interface IpAddress {
    version: 4 | 6;
    /** 4 bytes for IPv4, 16 for IPv6. */
    bytes: Uint8Array;
}
export interface IpRange extends IpAddress {
    /** How many leading bits are fixed: 0–32 for IPv4, 0–128 for IPv6. */
    prefix: number;
}
/**
 * An IPv4 or IPv6 address, or null. A zone (`fe80::1%eth0`) and brackets (`[::1]`) are
 * dropped. With `unmap`, an IPv4-mapped IPv6 address (`::ffff:192.0.2.1`, how dual-stack
 * servers report IPv4 clients) is read as the IPv4 address.
 */
export declare function parseIp(text: string, options?: {
    unmap?: boolean;
}): IpAddress | null;
/** A range in CIDR notation (`10.0.0.0/8`, `2001:db8::/32`) or a single address, or null. */
export declare function parseIpRange(text: string): IpRange | null;
/** The address as text: dotted IPv4, or RFC 5952 IPv6. */
export declare function formatIp(ip: IpAddress): string;
/** The range as stored: `address/prefix`. */
export declare const formatIpRange: (range: IpRange) => string;
export declare function ipInRange(ip: IpAddress, range: IpRange): boolean;
/** Whether every address of `inner` is in `outer`. */
export declare function rangeWithin(inner: IpRange, outer: IpRange): boolean;
/**
 * The entries normalized, without duplicates, in their order; or the ones that aren't an
 * address or CIDR range. Blank entries are skipped.
 */
export declare function normalizeIpAllowlist(entries: readonly string[]): {
    ok: true;
    list: string[];
} | {
    ok: false;
    invalid: string[];
};
/**
 * Whether a request from `ip` may use a token with this allowlist: always with an empty list,
 * never from an unknown or unreadable address otherwise. IPv4 clients reported as IPv4-mapped
 * IPv6 match IPv4 ranges.
 */
export declare function ipAllowed(ip: string | null | undefined, allowlist: readonly string[] | undefined): boolean;
/** Whether every range of `inner` lies inside some range of `outer`. */
export declare function allowlistWithin(inner: readonly string[], outer: readonly string[]): boolean;
