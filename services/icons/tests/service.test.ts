/**
 * Purpose: the icon service's decisions and answers with fake reads and a real cache in a temporary directory
 *          (Sprint 43 §7.2, items 4 and 5): a picture fetched once and then served from disk with its headers, ETag and
 *          304; HEAD with no body; a failure kept a day, an RPC failure and a not-yet mint not kept, no metadata kept
 *          five minutes; a stale picture served while it is fetched again; one fetch however many requests wait; a
 *          hidden mint has no icon and loses its file on the list's re-read; the cache's atomic writes, sweep and quota;
 *          the limits (2 at a time, 20 a minute from visitors, 6 per client, 12 per network, the global ones alone
 *          without keys) answer `no-store`; the route takes GET and HEAD of a mint address only, no query. Filter:
 *          `bun test services/icons -t "icon service"`.
 * Version: 0.3.0 (2026-11-17: no per-client bucket without keys; 0.2.0, the security review's fixes; 0.1.0)
 * Sprint:  43 (the token beside its ticker); security hardening, 2026-11-17
 */
import { afterEach, describe, expect, test } from "bun:test";
import { existsSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { readFileSync } from "node:fs";

import { IconRefused } from "../src/guarded-get";
import { createHidden } from "../src/hidden";
import { createIcons, type IconsDeps } from "../src/icons";
import { createLimiter, LIMITS } from "../src/limits";
import { createHandler } from "../src/server";
import { createStore, FRESH_FAIL_S, FRESH_NO_METADATA_S, FRESH_OK_S } from "../src/store";

const PNG = new Uint8Array(readFileSync(new URL("./images/orange.png", import.meta.url)));
const GIF = new Uint8Array(readFileSync(new URL("./images/orange.gif", import.meta.url)));
const MINT = "EKpQGSJtjMFqKZ9KQanSqYXRcF8fBopzLHYxdM65zcjm";
const OTHER = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
const KEY = "a".repeat(32);
const dirs: string[] = [];
afterEach(() => dirs.splice(0).forEach((d) => rmSync(d, { recursive: true, force: true })));

function rig(o: Partial<IconsDeps> & { clock?: { t: number }; hiddenFile?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "brot-icons-"));
  dirs.push(dir);
  const clock = o.clock ?? { t: 1_000_000 };
  const calls = { uri: 0, fetch: 0 };
  const store = createStore(dir);
  const hidden = createHidden(o.hiddenFile ?? null);
  const icons = createIcons({
    store,
    hidden,
    limiter: o.limiter ?? createLimiter(LIMITS, () => clock.t * 1_000),
    readUri: o.readUri ?? (async () => (calls.uri++, "https://meta.example/m.json")),
    fetchIcon: o.fetchIcon ?? (async () => (calls.fetch++, { bytes: PNG, type: "image/png" as const })),
    now: () => clock.t,
  });
  const handle = createHandler(icons);
  const get = (mint = MINT, init: RequestInit = {}, path = `/api/v1/icons/${mint}`) =>
    handle(new Request(`http://127.0.0.1${path}`, init));
  return { dir, clock, calls, store, hidden, icons, get };
}

describe("icon service", () => {
  test("a picture is fetched once, then served from disk with its headers, ETag and 304", async () => {
    const r = rig();
    const first = await r.get();
    expect(first.status).toBe(200);
    expect(new Uint8Array(await first.arrayBuffer())).toEqual(PNG);
    expect(
      Object.fromEntries(
        ["content-type", "x-content-type-options", "content-security-policy", "cache-control"].map((h) => [
          h,
          first.headers.get(h),
        ]),
      ),
    ).toEqual({
      "content-type": "image/png",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'",
      "cache-control": "public, max-age=300",
    });
    expect(first.headers.get("set-cookie")).toBeNull();
    const etag = first.headers.get("etag")!;
    expect((await r.get(MINT, { headers: { "if-none-match": etag } })).status).toBe(304);
    const head = await r.get(MINT, { method: "HEAD" });
    expect([head.status, (await head.arrayBuffer()).byteLength]).toEqual([200, 0]);
    expect(r.calls).toEqual({ uri: 1, fetch: 1 });
    expect(readdirSync(join(r.dir, "files"))).toHaveLength(1);
  });

  test("a failure is kept a day, an RPC failure is not kept", async () => {
    let fail: string | null = "not_raster";
    const r = rig({
      fetchIcon: async () => {
        if (fail) throw new IconRefused(fail as "not_raster");
        return { bytes: PNG, type: "image/png" };
      },
    });
    const none = await r.get();
    expect([none.status, none.headers.get("cache-control")]).toEqual([404, "public, max-age=300"]);
    fail = null;
    expect((await r.get()).status).toBe(404); // still within the day
    r.clock.t += FRESH_FAIL_S;
    expect((await r.get()).status).toBe(200);
    const rpc = rig({
      readUri: async () => {
        throw new IconRefused("rpc");
      },
    });
    expect((await rpc.get()).status).toBe(404);
    expect(rpc.store.get(MINT)).toBeNull();
    // an address that is not a mint yet is not kept either: asking before it exists cannot blank it (L2)
    const early = rig({
      readUri: async () => {
        throw new IconRefused("not_mint");
      },
    });
    expect((await early.get()).status).toBe(404);
    expect(early.store.get(MINT)).toBeNull();
    // no metadata yet is asked again after five minutes, not a day
    const bare = rig({
      readUri: async () => {
        throw new IconRefused("no_metadata");
      },
    });
    await bare.get();
    expect(bare.store.fresh(bare.store.get(MINT)!, bare.clock.t + FRESH_NO_METADATA_S - 1)).toBe(true);
    expect(bare.store.fresh(bare.store.get(MINT)!, bare.clock.t + FRESH_NO_METADATA_S)).toBe(false);
  });

  test("the cache: a cut write leaves no file; the sweep drops what nobody asked for; the quota evicts the oldest", async () => {
    const r = rig();
    writeFileSync(join(r.dir, "files", ".tmp-cut"), "half a picture");
    createStore(r.dir); // a restart deletes the temporary file a crash left
    expect(readdirSync(join(r.dir, "files"))).toEqual([]);
    r.store.putOk(MINT, PNG, "image/png", r.clock.t);
    r.store.putOk(OTHER, GIF, "image/gif", r.clock.t + 10);
    r.store.putFail("So11111111111111111111111111111111111111112", "not_raster", r.clock.t);
    expect(r.store.bytes()).toBe(PNG.byteLength + GIF.byteLength);
    expect(readdirSync(join(r.dir, "files")).some((n) => n.startsWith(".tmp-"))).toBe(false);
    expect(r.store.sweep(r.clock.t + FRESH_FAIL_S, 1_000_000)).toBe(1); // the failure, after its day
    expect(r.store.sweep(r.clock.t + FRESH_FAIL_S, GIF.byteLength)).toBe(1); // the oldest picture, over the quota
    expect([r.store.get(MINT), r.store.get(OTHER)?.outcome]).toEqual([null, "ok"]);
    expect(readdirSync(join(r.dir, "files"))).toHaveLength(1);
    expect(r.store.sweep(r.clock.t + 2 * FRESH_OK_S + 10, 1_000_000)).toBe(1); // unasked for twice its freshness
    expect(readdirSync(join(r.dir, "files"))).toHaveLength(0);
  });

  test("a stale picture is served at once and replaced behind it; the old file goes", async () => {
    let bytes = PNG;
    const r = rig({ fetchIcon: async () => ({ bytes, type: bytes === PNG ? "image/png" : "image/gif" }) });
    await r.get();
    r.clock.t += FRESH_OK_S;
    bytes = GIF;
    const stale = await r.get();
    expect(stale.headers.get("content-type")).toBe("image/png");
    await Bun.sleep(10);
    expect((await r.get()).headers.get("content-type")).toBe("image/gif");
    expect(readdirSync(join(r.dir, "files"))).toHaveLength(1);
  });

  test("one fetch however many requests wait on the same mint", async () => {
    const r = rig({ fetchIcon: async () => (await Bun.sleep(20), { bytes: PNG, type: "image/png" }) });
    const answers = await Promise.all([r.get(), r.get(), r.get(), r.get()]);
    expect(answers.map((a) => a.status)).toEqual([200, 200, 200, 200]);
    expect(r.calls.uri).toBe(1);
  });

  test("a hidden mint has no icon, and its file is deleted", async () => {
    const dir = mkdtempSync(join(tmpdir(), "brot-hidden-"));
    dirs.push(dir);
    const file = join(dir, "hidden.json");
    const r = rig({ hiddenFile: file });
    expect((await r.get()).status).toBe(200);
    writeFileSync(file, JSON.stringify([MINT]));
    r.hidden.refresh();
    r.icons.purgeHidden(); // as main.ts does on each re-read: the file goes before anyone asks again (M2)
    expect(readdirSync(join(r.dir, "files"))).toHaveLength(0);
    expect((await r.get()).status).toBe(404);
    expect(await r.icons.warm(MINT)).toBe(false);
    writeFileSync(file, "{broken");
    r.hidden.refresh();
    expect(r.hidden.lastError()).toBe("SyntaxError");
    expect(r.hidden.current().has(MINT)).toBe(true);
    expect(existsSync(file)).toBe(true);
  });

  test("limits: six a minute per client, twelve per network, twenty from visitors, the global ones alone without keys; over them, no-store", async () => {
    const clock = { t: 5_000 };
    const limiter = createLimiter(LIMITS, () => clock.t * 1_000);
    const one = (key: string | null, network: string | null = key) => {
      const release = limiter.start("demand", { key, network });
      release?.();
      return release !== null;
    };
    expect(Array.from({ length: 7 }, () => one(KEY))).toEqual([true, true, true, true, true, true, false]);
    // no key (the read API trusts no client): never one bucket for every visitor, only the twenty from visitors
    expect(Array.from({ length: 7 }, () => one(null)).filter(Boolean)).toHaveLength(7);
    // many client keys in one network: twelve in all, however the keys are spread (the security review, L1)
    const spread = createLimiter(LIMITS, () => clock.t * 1_000);
    const inNet = (i: number) => {
      const release = spread.start("demand", { key: String(i).repeat(32).slice(0, 32), network: "n".repeat(32) });
      release?.();
      return release !== null;
    };
    expect(Array.from({ length: 14 }, (_, i) => inNet(i)).filter(Boolean)).toHaveLength(12);
    for (let i = 0; i < 10; i += 1) one(String(i).repeat(32));
    expect(one("z".repeat(32))).toBe(false); // the twentieth visitor fetch is spent
    expect(limiter.start("prefetch", null)).not.toBeNull();
    clock.t += 60;
    expect(one(KEY)).toBe(true);
    const busy = createLimiter({ ...LIMITS, concurrency: 1 });
    const held = busy.start("prefetch", null);
    expect(busy.start("prefetch", null)).toBeNull();
    held!();
    held!(); // a second release changes nothing
    expect(busy.running()).toBe(0);
    const r = rig({ limiter: { start: () => null, running: () => 0 } });
    const none = await r.get(MINT, { headers: { "x-brot-client": KEY } });
    expect([none.status, none.headers.get("cache-control")]).toEqual([404, "no-store"]);
  });

  test("the route: GET and HEAD of a mint address only, no query; health counts outcomes", async () => {
    const r = rig();
    expect((await r.get(MINT, { method: "POST" })).status).toBe(405);
    expect((await r.get(MINT, {}, `/api/v1/icons/${MINT}?u=https://x`)).status).toBe(400);
    expect((await r.get(MINT, {}, "/api/v1/icons/not-a-mint")).status).toBe(404);
    expect((await r.get(MINT, {}, `/api/v1/icons/${"1".repeat(44)}`)).status).toBe(404);
    expect((await r.get(MINT, {}, `/api/v1/icons/${MINT}/x`)).status).toBe(404);
    await r.get(OTHER);
    const health = await (await r.get(MINT, {}, "/health")).json();
    expect(health).toEqual({ ok: true, counts: { ok: 1 } });
  });
});
