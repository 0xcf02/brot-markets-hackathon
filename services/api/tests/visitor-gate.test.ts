/**
 * Purpose: the read API's own rate limit (src/visitor-gate.ts; security hardening, 2026-11-17): a trusted visitor
 *          (Cloudflare's `cf-connecting-ip` beside the tunnel's header) has its own bucket, so one visitor's flood
 *          leaves another's requests alone; one IPv4 /24 or IPv6 /48 rotating addresses is held to its network's
 *          bucket; every request with no client to trust shares one global bucket (never a per-client one), which a
 *          flood can spend for untrusted callers only; a refusal is a 429 `rate_limited` with `Retry-After`, `no-store`
 *          and the API's CORS; health, the Crumbs routes and a mounted keyed API are not counted; tokens come back
 *          with time. Filter: `bun test services/api -t "visitor gate"`.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { describe, expect, test } from "bun:test";

import { createVisitorGate, type GateSettings } from "../src/visitor-gate";

const SECRET = "s".repeat(32);
const CORS = "https://v5.brot.markets";
const SETTINGS: GateSettings = {
  ratePerSecond: 2,
  burst: 5,
  networkMultiple: 4,
  untrustedPerSecond: 10,
  untrustedBurst: 8,
  maxKeys: 1_000,
};

function rig(o: { keyed?: boolean } = {}) {
  const clock = { t: 1_000_000 };
  const gate = createVisitorGate({
    settings: SETTINGS,
    trustCf: true,
    tunnelSecret: SECRET,
    cors: CORS,
    keyed: o.keyed,
    now: () => clock.t,
    salt: new Uint8Array(32),
  });
  const ask = (ip: string | null, path = "/api/v1/campaigns", tunnel = true) => {
    const headers: Record<string, string> = {};
    if (ip !== null) headers["cf-connecting-ip"] = ip;
    if (tunnel) headers["x-brot-tunnel"] = SECRET;
    return gate.check(new Request(`http://127.0.0.1${path}`, { headers }), "127.0.0.1");
  };
  const passes = (n: number, ip: string | null, path?: string, tunnel?: boolean) =>
    Array.from({ length: n }, () => ask(ip, path, tunnel) === null).filter(Boolean).length;
  return { gate, ask, passes, clock };
}

describe("visitor gate", () => {
  test("each trusted visitor its own bucket: one's flood leaves another's requests alone", async () => {
    const r = rig();
    expect(r.passes(20, "203.0.113.9")).toBe(5);
    const refused = r.ask("203.0.113.9")!;
    expect([refused.status, refused.headers.get("retry-after"), refused.headers.get("cache-control")]).toEqual([
      429,
      "1",
      "no-store",
    ]);
    expect(refused.headers.get("access-control-allow-origin")).toBe(CORS);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("rate_limited");
    expect(r.passes(5, "198.51.100.7")).toBe(5); // another network, untouched
    r.clock.t += 1_000; // two tokens back
    expect(r.passes(5, "203.0.113.9")).toBe(2);
  });

  test("one network rotating addresses is held to its own bucket, four clients wide", () => {
    const r = rig();
    let passed = 0;
    for (let i = 1; i <= 30; i += 1) passed += r.passes(5, `203.0.113.${i}`);
    expect(passed).toBe(20);
    let v6 = 0;
    for (let i = 1; i <= 30; i += 1) v6 += r.passes(5, `2001:db8:7:${i.toString(16)}::1`); // 30 /64s of one /48
    expect(v6).toBe(20);
    expect(r.passes(5, "192.0.2.1")).toBe(5);
  });

  test("no client to trust: one global bucket for all such requests, never a per-client one", () => {
    const r = rig();
    // Before Cloudflare's rule covers /api/v1/: no tunnel header, so cf-connecting-ip is not believed.
    expect(r.passes(4, "203.0.113.9", undefined, false) + r.passes(10, "198.51.100.7", undefined, false)).toBe(8);
    expect(r.ask(null, undefined, false)!.status).toBe(429); // the site's own server on loopback shares it
    expect(r.passes(5, "203.0.113.9")).toBe(5); // a trusted visitor is not held by the untrusted flood
    r.clock.t += 500; // five tokens back at ten a second
    expect(r.passes(10, null, undefined, false)).toBe(5);
  });

  test("not counted: health, the Crumbs routes, and the keyed API only while it is mounted", () => {
    const r = rig();
    r.passes(5, "203.0.113.9");
    expect(r.ask("203.0.113.9", "/api/v1/campaigns")?.status).toBe(429);
    for (const path of ["/api/v1/health", "/api/v1/crumbs/challenge", "/api/v1/crumbs/balance"])
      expect([path, r.ask("203.0.113.9", path)]).toEqual([path, null]);
    expect(r.ask("203.0.113.9", "/api/v1/keyed/campaigns")?.status).toBe(429);
    const keyed = rig({ keyed: true });
    keyed.passes(5, "203.0.113.9");
    expect(keyed.ask("203.0.113.9", "/api/v1/keyed/campaigns")).toBeNull();
  });

  test("a sweep forgets the buckets that are full again", () => {
    const r = rig();
    r.passes(3, "203.0.113.9");
    r.passes(3, "198.51.100.7");
    expect(r.gate.size()).toBe(4);
    r.clock.t += 60_000;
    r.gate.sweep();
    expect(r.gate.size()).toBe(0);
  });
});
