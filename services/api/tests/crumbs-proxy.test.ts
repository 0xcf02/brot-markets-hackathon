/**
 * Purpose: the Crumbs routes through the read API against a stub ledger on loopback (Sprint 34): exactly two headers
 *          forwarded (`content-type` and the derived `x-brot-client`; a spoofed one, cookies, authorization and
 *          forwarded addresses never), the body intact, the ledger's answer back with the API's CORS, 413 by declared
 *          length and by bytes, 504 on a slow ledger, 502 on a large answer, 503 when off, 400 with no client, the
 *          preflight, 405 for any other method, the 21st request of a minute refused, and the peer read from a served
 *          connection. Filter: `bun test services/api -t "crumbs routes"`.
 * Version: 0.1.0
 * Sprint:  34 (the site on v5: Crumbs through the read API)
 */
import { afterAll, describe, expect, test } from "bun:test";

import { clientKeyOf } from "../src/client-key";
import { createCrumbsProxy, type CrumbsProxyOptions } from "../src/crumbs-proxy";
import { createHandler } from "../src/routes";
import type { Store } from "../src/store";

/** Headers any fetch adds by itself; everything else the ledger sees was set by the proxy. */
const TRANSPORT = new Set(["host", "content-length", "connection", "user-agent", "accept", "accept-encoding"]);
const seen: { path: string; headers: Record<string, string>; body: string }[] = [];
let mode: "ok" | "slow" | "large" = "ok";
const ledger = Bun.serve({
  hostname: "127.0.0.1",
  port: 0,
  async fetch(request) {
    const headers = Object.fromEntries([...request.headers].filter(([name]) => !TRANSPORT.has(name)));
    seen.push({ path: new URL(request.url).pathname, headers, body: await request.text() });
    if (mode === "slow") await Bun.sleep(400);
    if (mode === "large") return new Response("x".repeat(70_000), { headers: { "content-type": "text/plain" } });
    return new Response(JSON.stringify({ ok: true }), {
      status: 201,
      headers: { "content-type": "application/json", "cache-control": "no-store", "x-ledger": "internal" },
    });
  },
});
afterAll(() => ledger.stop(true));

const BASE = `http://127.0.0.1:${ledger.port}`;
const SALT = new Uint8Array(32).fill(3);
const store: Store = { current: () => null, lastError: () => null, refresh: async () => {} };
const handler = (o: CrumbsProxyOptions = {}, base: string | null = BASE) =>
  createHandler(store, { corsOrigin: "https://brot.test", cluster: "devnet", crumbs: createCrumbsProxy(base, o) });
const post = (route: string, body: string, headers: Record<string, string> = {}) =>
  new Request(`http://api.test/api/v1/crumbs/${route}`, { method: "POST", body, headers });
const PEER = "203.0.113.7";

describe("crumbs routes", () => {
  test("forwards exactly two headers, the derived key, and the body intact", async () => {
    seen.length = 0;
    const body = JSON.stringify({ message: "signed text\nwith lines", signature: "c2lnbmVk" });
    const spoofed = {
      "content-type": "text/plain",
      "x-brot-client": "spoofed-client-0001",
      cookie: "session=placeholder",
      authorization: "Bearer placeholder",
      "x-forwarded-for": "198.51.100.9",
      "cf-connecting-ip": "198.51.100.10",
    };
    const res = await handler({ salt: SALT })(post("balance", body, spoofed), PEER);
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ok: true });
    expect(res.headers.get("access-control-allow-origin")).toBe("https://brot.test");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-ledger")).toBeNull();
    expect(seen).toEqual([
      {
        path: "/v1/crumbs/balance",
        headers: { "content-type": "application/json", "x-brot-client": clientKeyOf(PEER, SALT) },
        body,
      },
    ]);
  });

  test("413 by declared length and by bytes read; 400 with no client address", async () => {
    const h = handler();
    const declared = post("challenge", "{}", { "content-length": "999999" });
    expect((await h(declared, PEER)).status).toBe(413);
    const big = await h(post("challenge", "x".repeat(4_097)), PEER);
    expect([big.status, ((await big.json()) as any).error.code]).toEqual([413, "too_large"]);
    expect((await h(post("challenge", "{}"), null)).status).toBe(400);
    const cf = handler({ trustCf: true });
    const noCf = await cf(post("challenge", "{}", { "cf-connecting-ip": "nope" }), "127.0.0.1");
    expect([noCf.status, ((await noCf.json()) as any).error.code]).toEqual([400, "no_client"]);
  });

  test("504 on a slow ledger, 502 on a large answer, 503 when off; never the ledger's URL", async () => {
    try {
      mode = "slow";
      const slow = await handler({ timeoutMs: 100 })(post("redeem", "{}"), PEER);
      const text = await slow.text();
      expect([slow.status, JSON.parse(text).error.code]).toEqual([504, "ledger_timeout"]);
      expect(text).not.toContain(String(ledger.port));
      mode = "large";
      const large = await handler()(post("balance", "{}"), PEER);
      expect([large.status, ((await large.json()) as any).error.code]).toEqual([502, "ledger_too_large"]);
    } finally {
      mode = "ok";
    }
    for (const h of [handler({}, null), createHandler(store, { corsOrigin: "*", cluster: "devnet" })]) {
      const off = await h(post("balance", "{}"), PEER);
      expect([off.status, ((await off.json()) as any).error.code]).toEqual([503, "ledger_unavailable"]);
    }
  });

  test("the preflight answers; any other method is 405; other routes stay GET only", async () => {
    const h = handler();
    const pre = await h(new Request("http://api.test/api/v1/crumbs/balance", { method: "OPTIONS" }), PEER);
    expect(pre.status).toBe(204);
    expect(Object.fromEntries(pre.headers)).toMatchObject({
      "access-control-allow-origin": "https://brot.test",
      "access-control-allow-methods": "POST",
      "access-control-allow-headers": "content-type",
      "access-control-max-age": "600",
    });
    expect((await h(new Request("http://api.test/api/v1/crumbs/balance"), PEER)).status).toBe(405);
    const other = new Request("http://api.test/api/v1/campaigns", { method: "OPTIONS" });
    expect((await h(other, PEER)).status).toBe(405);
    expect((await h(new Request("http://api.test/api/v1/crumbs/other", { method: "POST" }), PEER)).status).toBe(405);
  });

  test("the 21st request of a minute from one client is refused; another client is not", async () => {
    const h = handler();
    const statuses: number[] = [];
    for (let i = 0; i < 21; i += 1) statuses.push((await h(post("challenge", "{}"), "2001:db8:1:2::" + i)).status);
    expect(statuses.slice(0, 20).every((s) => s === 201)).toBe(true);
    expect(statuses[20]).toBe(429);
    expect((await h(post("challenge", "{}"), "2001:db8:1:3::1")).status).toBe(201);
  });

  test("a served API reads the peer from its connection", async () => {
    seen.length = 0;
    const h = handler({ salt: SALT });
    const api = Bun.serve({
      hostname: "127.0.0.1",
      port: 0,
      fetch: (request, server) => h(request, server.requestIP(request)?.address ?? null),
    });
    try {
      const res = await fetch(`http://127.0.0.1:${api.port}/api/v1/crumbs/challenge`, {
        method: "POST",
        body: "{}",
        headers: { "x-brot-client": "spoofed-client-0002" },
        signal: AbortSignal.timeout(5_000),
      });
      expect(res.status).toBe(201);
      expect(seen[0].headers["x-brot-client"]).toBe(clientKeyOf("127.0.0.1", SALT));
    } finally {
      api.stop(true);
    }
  });
});
