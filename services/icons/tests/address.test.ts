/**
 * Purpose: the icon service's address rule (src/address.ts): every refused range of Sprint 43 §7.2 item 3, its edges,
 *          the IPv4-mapped forms of refused IPv4 addresses, and public addresses of both families allowed.
 *          Filter: `bun test services/icons -t "icon addresses"`.
 * Version: 0.1.0
 * Sprint:  43 (the token beside its ticker)
 */
import { describe, expect, test } from "bun:test";

import { isPublicAddress } from "../src/address";

describe("icon addresses", () => {
  test("private, loopback, link-local, CGNAT, documentation, multicast and reserved IPv4 are refused", () => {
    for (const a of [
      "0.0.0.0",
      "10.0.0.1",
      "10.255.255.255",
      "100.64.0.1",
      "100.127.255.255",
      "127.0.0.1",
      "127.8.9.10",
      "169.254.169.254",
      "172.16.0.1",
      "172.31.255.255",
      "192.0.0.8",
      "192.0.2.1",
      "192.88.99.1",
      "192.168.1.1",
      "198.18.0.1",
      "198.19.255.255",
      "198.51.100.7",
      "203.0.113.9",
      "224.0.0.1",
      "239.1.1.1",
      "240.0.0.1",
      "255.255.255.255",
    ])
      expect([a, isPublicAddress(a)]).toEqual([a, false]);
  });

  test("the edges of each range stay public", () => {
    for (const a of [
      "9.255.255.255",
      "11.0.0.0",
      "100.63.255.255",
      "100.128.0.0",
      "172.15.255.255",
      "172.32.0.0",
      "8.8.8.8",
      "1.1.1.1",
    ])
      expect([a, isPublicAddress(a)]).toEqual([a, true]);
  });

  test("IPv6: only global unicast, without Teredo, 6to4 or the documentation range", () => {
    for (const a of [
      "::",
      "::1",
      "fc00::1",
      "fd12:3456::1",
      "fe80::1",
      "ff02::1",
      "64:ff9b::7f00:1",
      "2001:db8::1",
      "2001::1",
      "2002:7f00:1::1",
      "100::1",
    ])
      expect([a, isPublicAddress(a)]).toEqual([a, false]);
    for (const a of ["2606:4700:4700::1111", "2a02:6ea0:d077::8", "2001:4860:4860::8888"])
      expect([a, isPublicAddress(a)]).toEqual([a, true]);
  });

  test("an IPv4-mapped IPv6 address is judged as its IPv4", () => {
    for (const a of [
      "::ffff:127.0.0.1",
      "::ffff:7f00:1",
      "::ffff:10.0.0.1",
      "0:0:0:0:0:ffff:169.254.169.254",
      "::FFFF:192.168.0.1",
    ])
      expect([a, isPublicAddress(a)]).toEqual([a, false]);
    expect(isPublicAddress("::ffff:8.8.8.8")).toBe(true);
  });

  test("anything that is not an address is refused", () => {
    for (const a of ["", "localhost", "example.com", "[::1]", "1.2.3", "fe80::1%eth0"])
      expect(isPublicAddress(a)).toBe(false);
  });
});
