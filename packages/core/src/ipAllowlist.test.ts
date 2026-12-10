import { describe, expect, it } from "vitest";
import { allowlistWithin, ipAllowed, normalizeIpAllowlist, parseIp } from "./ipAllowlist";

describe("IP allowlists", () => {
  it("normalizes addresses and CIDR ranges, IPv4 and IPv6", () => {
    expect(
      normalizeIpAllowlist([
        "203.0.113.7",
        " 10.1.2.3/8 ",
        "2001:DB8:0:0:0:0:0:1",
        "2001:db8:abcd::/48",
        "",
        "10.0.0.0/8",
        "::ffff:192.0.2.1",
      ]),
    ).toEqual({
      ok: true,
      list: [
        "203.0.113.7/32",
        "10.0.0.0/8",
        "2001:db8::1/128",
        "2001:db8:abcd::/48",
        "::ffff:c000:201/128",
      ],
    });
  });

  it("names the entries that aren't addresses or ranges", () => {
    expect(
      normalizeIpAllowlist([
        "10.0.0.0/33",
        "256.1.1.1",
        "01.2.3.4",
        "2001:db8::/129",
        "1::2::3",
        "example.com",
        "::1",
      ]),
    ).toEqual({
      ok: false,
      invalid: ["10.0.0.0/33", "256.1.1.1", "01.2.3.4", "2001:db8::/129", "1::2::3", "example.com"],
    });
  });

  it("allows IPv4 addresses inside a range and refuses the rest", () => {
    const list = ["198.51.100.0/24", "203.0.113.7/32"];
    expect(ipAllowed("198.51.100.200", list)).toBe(true);
    expect(ipAllowed("203.0.113.7", list)).toBe(true);
    expect(ipAllowed("203.0.113.8", list)).toBe(false);
    expect(ipAllowed("198.51.101.1", list)).toBe(false);
    // Dual-stack servers report IPv4 clients as IPv4-mapped IPv6.
    expect(ipAllowed("::ffff:198.51.100.9", list)).toBe(true);
  });

  it("allows IPv6 addresses inside a range and refuses the rest", () => {
    const list = ["2001:db8:abcd::/48"];
    expect(ipAllowed("2001:db8:abcd:12::1", list)).toBe(true);
    expect(ipAllowed("[2001:DB8:ABCD::ff]", list)).toBe(true);
    expect(ipAllowed("fe80::1%eth0", ["fe80::/10"])).toBe(true);
    expect(ipAllowed("2001:db8:abce::1", list)).toBe(false);
    // An IPv4 address never matches an IPv6 range, nor the other way round.
    expect(ipAllowed("10.0.0.1", list)).toBe(false);
    expect(ipAllowed("2001:db8:abcd::1", ["0.0.0.0/0"])).toBe(false);
  });

  it("allows everyone without a list, and nobody unknown with one", () => {
    expect(ipAllowed(null, [])).toBe(true);
    expect(ipAllowed("192.0.2.1", undefined)).toBe(true);
    expect(ipAllowed(null, ["0.0.0.0/0"])).toBe(false);
    expect(ipAllowed("unknown", ["0.0.0.0/0", "::/0"])).toBe(false);
    expect(ipAllowed("192.0.2.1", ["0.0.0.0/0"])).toBe(true);
    expect(ipAllowed("::1", ["::/0"])).toBe(true);
  });

  it("tells whether one list lies inside another", () => {
    expect(allowlistWithin(["10.1.0.0/16", "10.2.3.4/32"], ["10.0.0.0/8"])).toBe(true);
    expect(allowlistWithin(["10.0.0.0/7"], ["10.0.0.0/8"])).toBe(false);
    expect(allowlistWithin(["2001:db8:1::/48"], ["2001:db8::/32", "10.0.0.0/8"])).toBe(true);
    expect(allowlistWithin(["11.0.0.1/32"], ["10.0.0.0/8"])).toBe(false);
  });

  it("parses the IPv6 forms", () => {
    expect(parseIp("::")?.bytes.every((byte) => byte === 0)).toBe(true);
    expect(parseIp("::1.2.3.4")?.bytes.slice(12)).toEqual(new Uint8Array([1, 2, 3, 4]));
    expect(parseIp("1:2:3:4:5:6:7:8:9")).toBeNull();
    expect(parseIp("1:2:3:4:5:6:7")).toBeNull();
    expect(parseIp("12345::")).toBeNull();
  });
});
