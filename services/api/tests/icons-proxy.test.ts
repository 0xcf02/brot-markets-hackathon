/**
 * Purpose: the icons route through the read API against a stub icon service on loopback (Sprint 43 §7.2, item 1): a
 *          mint path only, GET and HEAD, no query; exactly three headers leave (`if-none-match` and the salted
 *          `x-brot-client` and `x-brot-network`, never the address, a cookie or `cf-connecting-ip` itself); with a
 *          tunnel secret, Cloudflare's header counts only beside the tunnel's, and without a client to trust no key
 *          leaves at all (2026-11-17); the picture, its type, cache and ETag
 *          come back with the API's `nosniff`, `default-src 'none'` and CORS, and nothing else of the answer; a 304
 *          carries no body; failures in the API's error shape (off, unreachable, too large).
 *          Filter: `bun test services/api -t "icons route"`.
 * Version: 0.3.0 (2026-11-17: no key without a trusted client; 0.2.0, the security review: the network key, the tunnel)
 * Sprint:  43 (the token beside its ticker); security hardening, 2026-11-17
 */
import { afterEach, describe, expect, test } from "bun:test";

import { createIconsProxy, ICONS_MAX_BYTES } from "../src/icons-proxy";
import { createHandler } from "../src/routes";
import { createStore } from "../src/store";

const MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]);
let stub: ReturnType<typeof Bun.serve> | null = null;
afterEach(() => {
  stub?.stop(true);
  stub = null;
});

type Seen = { path: string; headers: Record<string, string> };

function serveStub(answer: (request: Request) => Response) {
  const seen: Seen[] = [];
  const record = (r: Request) => seen.push({ path: new URL(r.url).pathname, headers: Object.fromEntries(r.headers) });
  stub = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch: (r) => (record(r), answer(r)) });
  return { seen, base: `http://127.0.0.1:${stub.port}` };
}

const handlerFor = (base: string | null, trustCf = false) =>
  createHandler(createStore({} as Parameters<typeof createStore>[0]), {
    corsOrigin: "https://v5.brot.markets",
    cluster: "devnet",
    icons: createIconsProxy(base, { trustCf, salt: new Uint8Array(32) }),
  });

describe("icons route", () => {
  test("the picture comes back with its own headers and the API's; two headers leave", async () => {
    const { seen, base } = serveStub(
      () =>
        new Response(PNG, {
          headers: {
            "content-type": "image/png",
            "cache-control": "public, max-age=300",
            etag: '"abc"',
            "set-cookie": "x=1",
            server: "icons",
            "x-other": "1",
          },
        }),
    );
    const handle = handlerFor(base, true);
    const answer = await handle(
      new Request(`http://127.0.0.1/api/v1/icons/${MINT}`, {
        headers: { cookie: "s=1", "cf-connecting-ip": "203.0.113.9", "if-none-match": '"old"', authorization: "x" },
      }),
      "127.0.0.1",
    );
    expect(answer.status).toBe(200);
    expect(new Uint8Array(await answer.arrayBuffer())).toEqual(PNG);
    expect([...answer.headers.keys()].sort()).toEqual(
      [
        "access-control-allow-origin",
        "cache-control",
        "content-length",
        "content-security-policy",
        "content-type",
        "etag",
        "x-content-type-options",
      ].filter((h) => h !== "content-length" || answer.headers.has("content-length")),
    );
    expect(answer.headers.get("content-security-policy")).toBe("default-src 'none'");
    expect(answer.headers.get("x-content-type-options")).toBe("nosniff");
    const sent = seen[0];
    expect(sent.path).toBe(`/api/v1/icons/${MINT}`);
    const forwarded = Object.keys(sent.headers).filter(
      (h) => !["host", "accept", "user-agent", "accept-encoding", "connection"].includes(h),
    );
    expect(forwarded.sort()).toEqual(["if-none-match", "x-brot-client", "x-brot-network"]);
    expect(sent.headers["x-brot-client"]).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(sent.headers["x-brot-network"]).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(sent.headers["x-brot-client"]).not.toContain("203.0.113.9");
    expect(sent.headers["x-brot-network"]).not.toBe(sent.headers["x-brot-client"]);
  });

  test("with a tunnel secret, cf-connecting-ip counts only beside the tunnel's header (the security review, L1)", async () => {
    const { seen, base } = serveStub(() => new Response(PNG, { headers: { "content-type": "image/png" } }));
    const secret = "s".repeat(32);
    const handle = createHandler(createStore({} as Parameters<typeof createStore>[0]), {
      corsOrigin: "*",
      cluster: "devnet",
      icons: createIconsProxy(base, { trustCf: true, tunnelSecret: secret, salt: new Uint8Array(32) }),
    });
    const ask = (headers: Record<string, string>) =>
      handle(new Request(`http://127.0.0.1/api/v1/icons/${MINT}`, { headers }), "127.0.0.1");
    await ask({ "cf-connecting-ip": "203.0.113.9", "x-brot-tunnel": secret });
    await ask({ "cf-connecting-ip": "198.51.100.7", "x-brot-tunnel": secret });
    await ask({ "cf-connecting-ip": "198.51.100.7" }); // a local caller posing as a visitor: no client at all
    await ask({});
    await ask({ "cf-connecting-ip": "198.51.100.7", "x-brot-tunnel": "t".repeat(32) });
    const keys = seen.map((s) => s.headers["x-brot-client"]);
    const networks = seen.map((s) => s.headers["x-brot-network"]);
    expect(keys[0]).toMatch(/^[A-Za-z0-9_-]{32}$/);
    expect(keys[0]).not.toBe(keys[1]);
    // The hardening of 2026-11-17: without the tunnel's header no key leaves, so the icon service applies its global
    // limits alone instead of one per-client bucket that every visitor (the loopback address) shared.
    expect([keys[2], keys[3], keys[4], networks[2], networks[3], networks[4]]).toEqual(Array(6).fill(undefined));
  });

  test("Cloudflare's header on every /api/v1 path: each visitor its own key; none without the header", async () => {
    const { seen, base } = serveStub(() => new Response(PNG, { headers: { "content-type": "image/png" } }));
    const secret = "s".repeat(32);
    const handle = createHandler(createStore({} as Parameters<typeof createStore>[0]), {
      corsOrigin: "*",
      cluster: "devnet",
      icons: createIconsProxy(base, { trustCf: true, tunnelSecret: secret, salt: new Uint8Array(32) }),
    });
    const ask = (headers: Record<string, string>, peer: string | null = "127.0.0.1") =>
      handle(new Request(`http://127.0.0.1/api/v1/icons/${MINT}`, { headers }), peer);
    for (const ip of ["203.0.113.9", "203.0.113.10", "2001:db8:1:2::5", "2001:db8:1:2::6"])
      expect((await ask({ "cf-connecting-ip": ip, "x-brot-tunnel": secret })).status).toBe(200);
    expect((await ask({ "cf-connecting-ip": "203.0.113.9" }, "::1")).status).toBe(200);
    expect((await ask({ "cf-connecting-ip": "not an address", "x-brot-tunnel": secret })).status).toBe(200);
    const keys = seen.map((s): string | null => s.headers["x-brot-client"] ?? null);
    const networks = seen.map((s): string | null => s.headers["x-brot-network"] ?? null);
    expect(new Set(keys.slice(0, 3)).size).toBe(3);
    expect(keys[3]).toBe(keys[2]); // one IPv6 /64, one client
    expect(networks[1]).toBe(networks[0]); // one IPv4 /24, one network
    expect([keys[4], keys[5], networks[4], networks[5]]).toEqual([null, null, null, null]);
    // The tunnel's secret and the visitor's address never reach the icon service.
    expect(seen.some((s) => "x-brot-tunnel" in s.headers || "cf-connecting-ip" in s.headers)).toBe(false);
  });

  test("a 304 has no body; HEAD has none; a query, another path or method is refused before the service", async () => {
    const { seen, base } = serveStub((r) =>
      r.headers.get("if-none-match") === '"abc"'
        ? new Response(null, { status: 304, headers: { etag: '"abc"' } })
        : new Response(PNG, { headers: { "content-type": "image/png" } }),
    );
    const handle = handlerFor(base);
    const not = await handle(
      new Request(`http://127.0.0.1/api/v1/icons/${MINT}`, { headers: { "if-none-match": '"abc"' } }),
      "127.0.0.1",
    );
    expect([not.status, (await not.arrayBuffer()).byteLength]).toEqual([304, 0]);
    const head = await handle(new Request(`http://127.0.0.1/api/v1/icons/${MINT}`, { method: "HEAD" }), "127.0.0.1");
    expect([head.status, (await head.arrayBuffer()).byteLength]).toEqual([200, 0]);
    const before = seen.length;
    expect((await handle(new Request(`http://127.0.0.1/api/v1/icons/${MINT}?u=https://x`), null)).status).toBe(400);
    expect((await handle(new Request("http://127.0.0.1/api/v1/icons/not-a-mint"), null)).status).toBe(404);
    expect((await handle(new Request(`http://127.0.0.1/api/v1/icons/${MINT}`, { method: "POST" }), null)).status).toBe(
      405,
    );
    expect(seen.length).toBe(before);
  });

  test("the token list (§7.4) takes the same way: forwarded whole, a query refused before the service", async () => {
    const list = JSON.stringify({ builtAt: 1, floorUsd: 50_000, kindOpen: true, solUsd: 90, tokens: [] });
    const { seen, base } = serveStub(
      () => new Response(list, { headers: { "content-type": "application/json", etag: '"t1"' } }),
    );
    const handle = handlerFor(base);
    const answer = await handle(new Request("http://127.0.0.1/api/v1/tokens"), "127.0.0.1");
    expect(answer.status).toBe(200);
    expect(await answer.text()).toBe(list);
    expect(answer.headers.get("etag")).toBe('"t1"');
    expect(seen.at(-1)!.path).toBe("/api/v1/tokens");
    const before = seen.length;
    expect((await handle(new Request("http://127.0.0.1/api/v1/tokens?q=BONK"), null)).status).toBe(400);
    expect((await handle(new Request("http://127.0.0.1/api/v1/tokens/x"), null)).status).toBe(404);
    expect(seen.length).toBe(before);
  });

  test("off, unreachable or too large: the API's error shape", async () => {
    const off = await handlerFor(null)(new Request(`http://127.0.0.1/api/v1/icons/${MINT}`), null);
    expect([off.status, ((await off.json()) as { error: { code: string } }).error.code]).toEqual([
      503,
      "icons_unavailable",
    ]);
    const gone = await handlerFor("http://127.0.0.1:1")(new Request(`http://127.0.0.1/api/v1/icons/${MINT}`), null);
    expect([gone.status, ((await gone.json()) as { error: { code: string } }).error.code]).toEqual([
      503,
      "icons_unavailable",
    ]);
    const { base } = serveStub(() => new Response(new Uint8Array(ICONS_MAX_BYTES + 1)));
    const big = await handlerFor(base)(new Request(`http://127.0.0.1/api/v1/icons/${MINT}`), null);
    expect([big.status, ((await big.json()) as { error: { code: string } }).error.code]).toEqual([
      502,
      "icons_too_large",
    ]);
  });
});
