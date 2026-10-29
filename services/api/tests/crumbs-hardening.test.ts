/**
 * Purpose: the Crumbs routes' review-round hardening against a stub ledger on loopback (Sprint 34): a full key table
 *          sends a new visitor to a shared bucket, never a blanket 429; the coarser limit per IPv6 /48 and IPv4 /24; a
 *          refused request counted by neither limit; a quiet limiter forgets on its timer; with a tunnel secret, a
 *          request without the matching `x-brot-tunnel` is refused before `cf-connecting-ip` is read; 205 and 304 from
 *          the ledger pass through without a body; `cache-control: no-store` forced; no CORS header for `*`.
 *          Filter: `bun test services/api -t "crumbs hardening"`.
 * Version: 0.1.0
 * Sprint:  34 (the review round)
 */
import { afterAll, describe, expect, test } from "bun:test";

import { clientKeyOf, networkOf } from "../src/client-key";
import { createClientLimiter } from "../src/client-limit";
import { createCrumbsProxy, type CrumbsProxyOptions } from "../src/crumbs-proxy";
import { createHandler } from "../src/routes";
import type { Store } from "../src/store";

const seen: string[] = [];
let status = 200;
const ledger = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  fetch(request) {
    seen.push(request.headers.get("x-brot-client") ?? "");
    if (status === 205 || status === 304) return new Response(null, { status });
    return new Response(JSON.stringify({ ok: true }), {
      status,
      headers: { "content-type": "application/json", "cache-control": "public, max-age=600" },
    });
  },
});
afterAll(() => ledger.stop(true));

const BASE = `http://127.0.0.1:${ledger.port}`;
const SALT = new Uint8Array(32).fill(5);
const SECRET = "t".repeat(40);
const store: Store = { current: () => null, lastError: () => null, refresh: async () => {} };
const handler = (o: CrumbsProxyOptions = {}, cors = "https://brot.test") =>
  createHandler(store, { corsOrigin: cors, cluster: "devnet", crumbs: createCrumbsProxy(BASE, o) });
const post = (headers: Record<string, string> = {}) =>
  new Request("http://api.test/api/v1/crumbs/balance", { method: "POST", body: "{}", headers });
const MINUTE = { windowMs: 60_000, maxKeys: 10_000, overflowBuckets: 1_024 };

describe("crumbs hardening", () => {
  test("a full key table sends a new visitor to a shared bucket: never a blanket 429", async () => {
    const h = handler({ limit: { ...MINUTE, count: 20, maxKeys: 5 } });
    for (let i = 0; i < 5; i += 1) expect((await h(post(), `2001:db8:${i}::1`)).status).toBe(200);
    for (let i = 5; i < 25; i += 1) expect((await h(post(), `2001:db8:${i}::1`)).status).toBe(200);
  });

  test("the coarser limit per /48 and per /24; another network unaffected", async () => {
    const h = handler({ networkLimit: { ...MINUTE, count: 3 } });
    for (let i = 0; i < 3; i += 1) expect((await h(post(), `2001:db8:7:${i}::1`)).status).toBe(200);
    expect((await h(post(), "2001:db8:7:99::1")).status).toBe(429); // another /64 of the same /48
    expect((await h(post(), "2001:db8:8::1")).status).toBe(200);
    for (let i = 1; i <= 3; i += 1) expect((await h(post(), `198.51.100.${i}`)).status).toBe(200);
    expect((await h(post(), "198.51.100.200")).status).toBe(429);
    expect((await h(post(), "198.51.101.1")).status).toBe(200);
    expect(networkOf("198.51.100.7")).toBe("198.51.100.0/24");
    expect(networkOf("2001:db8:7:2::/64")).toBe("2001:db8:7::/48");
  });

  test("a request one limit refuses is counted by neither", async () => {
    const h = handler({ limit: { ...MINUTE, count: 1 }, networkLimit: { ...MINUTE, count: 3 } });
    expect((await h(post(), "203.0.113.1")).status).toBe(200);
    for (let i = 0; i < 3; i += 1) expect((await h(post(), "203.0.113.1")).status).toBe(429);
    expect((await h(post(), "203.0.113.2")).status).toBe(200);
    expect((await h(post(), "203.0.113.3")).status).toBe(200);
    expect((await h(post(), "203.0.113.4")).status).toBe(429); // the /24's three
  });

  test("a quiet limiter forgets its keys on its timer", async () => {
    const limiter = createClientLimiter({ count: 1, windowMs: 30, maxKeys: 10, overflowBuckets: 1 });
    try {
      expect(limiter.take("a")).toBe(true);
      expect(limiter.size()).toBe(1);
      await Bun.sleep(150);
      expect(limiter.size()).toBe(0);
    } finally {
      limiter.stop();
    }
  });

  test("with a tunnel secret, no matching x-brot-tunnel is a 403 before cf-connecting-ip is read", async () => {
    const h = handler({ trustCf: true, tunnelSecret: SECRET, salt: SALT });
    seen.length = 0;
    const visitor = { "cf-connecting-ip": "203.0.113.9" };
    for (const headers of [
      visitor,
      { ...visitor, "x-brot-tunnel": "u".repeat(40) },
      { ...visitor, "x-brot-tunnel": "t" },
    ]) {
      const res = await h(post(headers), "127.0.0.1");
      expect([res.status, ((await res.json()) as any).error.code]).toEqual([403, "not_tunnel"]);
    }
    expect(seen).toEqual([]);
    const ok = await h(post({ ...visitor, "x-brot-tunnel": SECRET }), "127.0.0.1");
    expect(ok.status).toBe(200);
    expect(seen).toEqual([clientKeyOf("203.0.113.9", SALT)]);
  });

  test("205 and 304 pass through without a body; no-store forced; no CORS header for *", async () => {
    try {
      for (const s of [205, 304]) {
        status = s;
        const res = await handler()(post(), "203.0.113.20");
        expect([res.status, await res.text()]).toEqual([s, ""]);
      }
    } finally {
      status = 200;
    }
    const named = await handler()(post(), "203.0.113.21");
    expect(named.headers.get("cache-control")).toBe("no-store");
    expect(named.headers.get("access-control-allow-origin")).toBe("https://brot.test");
    const any = handler({}, "*");
    const open = await any(post(), "203.0.113.22");
    expect([open.status, open.headers.get("access-control-allow-origin")]).toEqual([200, null]);
    const refused = await any(new Request("http://api.test/api/v1/crumbs/balance"), "203.0.113.22");
    expect(refused.headers.get("access-control-allow-origin")).toBeNull();
    const pre = await any(new Request("http://api.test/api/v1/crumbs/balance", { method: "OPTIONS" }), "203.0.113.22");
    expect([pre.status, pre.headers.get("access-control-allow-origin")]).toEqual([204, null]);
  });
});
