/**
 * Purpose: the Crumbs routes' client key and limit, pure (Sprint 34): IPv4 kept as is, IPv4-mapped IPv6 read as its
 *          IPv4, any other IPv6 cut to its /64 (`::` expanded), two addresses of one /64 one key and two /64s two keys,
 *          the key salted and 32 base64url characters, Cloudflare's header read only when the switch is on and the
 *          peer is loopback; the limiter's 20 a minute, its cap on keys, and keys forgotten after their window.
 *          Addresses are documentation ranges (RFC 5737, RFC 3849). Filter: `bun test services/api -t "client key"`.
 *          Since 2026-11-17, the trusted client of the per-client limits (`trustedClientOf`).
 * Version: 0.2.0 (2026-11-17: the trusted client; 0.1.0)
 * Sprint:  34 (the site on v5: Crumbs through the read API); security hardening, 2026-11-17
 */
import { describe, expect, test } from "bun:test";

import {
  clientAddressOf,
  clientKeyOf,
  normaliseAddress,
  parseAddress,
  prefix64,
  trustedClientOf,
} from "../src/client-key";
import { createClientLimiter } from "../src/client-limit";

const SALT = new Uint8Array(32).fill(7);
const keyOf = (peer: string | null, cf: string | null = null, trust = false) => {
  const address = clientAddressOf(peer, cf, trust);
  return address === null ? null : clientKeyOf(address, SALT);
};

describe("client key", () => {
  test("IPv4 as is; IPv4-mapped IPv6 as its IPv4; anything that does not parse is null", () => {
    expect(normaliseAddress("203.0.113.7")).toBe("203.0.113.7");
    expect(normaliseAddress("::ffff:203.0.113.7")).toBe("203.0.113.7");
    expect(normaliseAddress("::ffff:cb00:7107")).toBe("203.0.113.7");
    expect(normaliseAddress("[::FFFF:203.0.113.7]")).toBe("203.0.113.7");
    for (const bad of ["", "203.0.113", "203.0.113.256", "203.0.113.07", "1:2:3:4:5:6:7:8:9", "1::2::3", "g::1", "x"])
      expect(normaliseAddress(bad)).toBeNull();
  });

  test("IPv6 cut to its first 64 bits, full or with ::", () => {
    expect(prefix64("2001:0db8:0001:0002:0003:0004:0005:0006")).toBe("2001:db8:1:2::/64");
    expect(prefix64("2001:db8:1:2::9")).toBe("2001:db8:1:2::/64");
    expect(prefix64("2001:db8::1")).toBe("2001:db8:0:0::/64");
    expect(prefix64("::1")).toBe("0:0:0:0::/64");
    expect(prefix64("2001:db8:1:2:3:4:203.0.113.7")).toBe("2001:db8:1:2::/64");
    expect(prefix64("fe80::1%eth0")).toBe("fe80:0:0:0::/64");
    expect(prefix64("203.0.113.7")).toBeNull();
    expect(parseAddress("1:2:3:4:5:6:7::8")).toBeNull(); // `::` must stand for at least one group
  });

  test("two addresses of one /64 give one key; two /64s two keys; the key is salted, 32 base64url characters", () => {
    const a = keyOf("2001:db8:1:2::1");
    expect(a).toBe(keyOf("2001:db8:1:2:ffff:ffff:ffff:ffff"));
    expect(a).not.toBe(keyOf("2001:db8:1:3::1"));
    expect(keyOf("203.0.113.7")).not.toBe(keyOf("203.0.113.8"));
    expect(keyOf("203.0.113.7")).toBe(keyOf("::ffff:203.0.113.7"));
    expect(a).toMatch(/^[A-Za-z0-9_-]{32}$/); // what the ledger's `x-brot-client` accepts
    expect(clientKeyOf("203.0.113.7", new Uint8Array(32).fill(8))).not.toBe(keyOf("203.0.113.7"));
    expect(a).not.toContain("2001"); // the key carries no part of the address
  });

  test("Cloudflare's header only when the switch is on and the peer is loopback; then it must parse", () => {
    expect(clientAddressOf("203.0.113.7", "198.51.100.1", false)).toBe("203.0.113.7");
    expect(clientAddressOf("203.0.113.7", "198.51.100.1", true)).toBe("203.0.113.7"); // a public peer is the client
    expect(clientAddressOf("127.0.0.1", "198.51.100.1", false)).toBe("127.0.0.1");
    expect(clientAddressOf("127.0.0.1", "198.51.100.1", true)).toBe("198.51.100.1");
    expect(clientAddressOf("::1", "2001:db8:1:2::5", true)).toBe("2001:db8:1:2::/64");
    expect(clientAddressOf("::ffff:127.0.0.1", " 198.51.100.1 ", true)).toBe("198.51.100.1");
    expect(clientAddressOf("127.0.0.1", "not an address", true)).toBeNull();
    expect(clientAddressOf("127.0.0.1", null, true)).toBeNull();
    expect(clientAddressOf(null, "198.51.100.1", true)).toBeNull();
  });

  test("the trusted client (2026-11-17): a loopback peer is never one; Cloudflare's header only beside the tunnel's", () => {
    const secret = "s".repeat(32);
    const ask = (peer: string | null, headers: Record<string, string>, o: Parameters<typeof trustedClientOf>[2]) =>
      trustedClientOf(new Request("http://127.0.0.1/api/v1/campaigns", { headers }), peer, o);
    const cf = { "cf-connecting-ip": "198.51.100.1" };
    const tunnelled = { ...cf, "x-brot-tunnel": secret };
    const strict = { trustCf: true, tunnelSecret: secret };
    expect(ask("127.0.0.1", tunnelled, strict)).toBe("198.51.100.1");
    expect(ask("::1", { "cf-connecting-ip": "2001:db8:1:2::5" }, { trustCf: true })).toBe("2001:db8:1:2::/64");
    expect(ask("127.0.0.1", cf, strict)).toBeNull(); // no tunnel header
    expect(ask("127.0.0.1", { ...cf, "x-brot-tunnel": "t".repeat(32) }, strict)).toBeNull();
    expect(ask("127.0.0.1", tunnelled, { trustCf: false, tunnelSecret: secret })).toBeNull(); // switch off
    expect(ask("127.0.0.1", {}, { trustCf: false })).toBeNull(); // never the loopback address itself
    expect(ask("127.0.0.1", { "x-brot-tunnel": secret }, strict)).toBeNull();
    expect(ask("203.0.113.7", tunnelled, strict)).toBe("203.0.113.7");
    expect(ask(null, tunnelled, strict)).toBeNull();
  });
});

describe("client key limit", () => {
  test("20 a minute per key; the 21st refused; another key unaffected; a new window after the minute", () => {
    let now = 1_000;
    const limiter = createClientLimiter(undefined, () => now);
    for (let i = 0; i < 20; i += 1) expect(limiter.take("a")).toBe(true);
    expect(limiter.take("a")).toBe(false);
    expect(limiter.take("b")).toBe(true);
    now += 60_000;
    expect(limiter.take("a")).toBe(true);
  });

  test("past the cap on keys a new key counts in a shared bucket, and keys are forgotten once their window passed", () => {
    let now = 0;
    const limit = { count: 2, windowMs: 1_000, maxKeys: 3, overflowBuckets: 1 };
    const limiter = createClientLimiter(limit, () => now, { sweepTimer: false });
    for (const key of ["a", "b", "c"]) expect(limiter.take(key)).toBe(true);
    expect(limiter.take("d")).toBe(true); // not refused: the overflow bucket
    expect(limiter.take("e")).toBe(true);
    expect(limiter.take("f")).toBe(false); // the one bucket is full; the kept keys are not
    expect(limiter.size()).toBe(4);
    now = 500;
    expect(limiter.take("a")).toBe(true); // a known key still counts in its window
    now = 1_000;
    expect(limiter.take("d")).toBe(true); // a, b, c and the bucket forgotten
    expect(limiter.size()).toBe(1);
  });
});
