/**
 * Purpose: brot-rpc's per-client daily caps (src/daily-caps.ts; security hardening, 2026-11-17). Pure: a client's reads
 *          stop at its cap while its signing calls go on; one IPv4 /24 or IPv6 /48 rotating addresses stops at its
 *          network's cap; a UTC midnight forgets every count and renews the salt; a full table sends new keys to shared
 *          buckets. Through the relay: the refusal is the rate refusal the site already handles (HTTP 429, -32001, no
 *          upstream call, nothing spent), with a Retry-After to midnight; another visitor is untouched; a cached answer
 *          counts for nothing; the settings come from the environment. Filter: `bun test services/rpc -t "daily caps"`.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { describe, expect, test } from "bun:test";

import { loadRelayConfig } from "../src/config";
import { createDailyCaps, DAILY_CAPS, networkKey, type DailyCapSettings } from "../src/daily-caps";
import { REFUSED } from "../src/relay";
import { ADDR, setup } from "./kit";

const SMALL: DailyCapSettings = {
  clientReads: 10,
  clientSigning: 6,
  networkReads: 25,
  networkSigning: 12,
  maxKeys: 100,
};
const NOON = Date.UTC(2026, 10, 17, 12);

describe("daily caps", () => {
  test("a client's reads stop at its cap; its signing calls go on, to their own cap", () => {
    const caps = createDailyCaps({ caps: SMALL, now: () => NOON });
    expect([1, 2, 3, 4].map(() => caps.spend("203.0.113.9", 3, false))).toEqual([true, true, true, false]);
    expect(caps.spend("203.0.113.9", 1, false)).toBe(true); // 10 exactly
    expect(caps.spend("203.0.113.9", 1, false)).toBe(false);
    expect([5, 1, 1].map((w) => caps.spend("203.0.113.9", w, true))).toEqual([true, true, false]);
    expect(caps.spend("198.51.100.7", 3, false)).toBe(true); // another network, untouched
    expect(caps.resetIn()).toBe(12 * 3_600);
  });

  test("one network rotating addresses stops at the network's cap; IPv6 by /64 and /48", () => {
    const caps = createDailyCaps({ caps: SMALL, now: () => NOON });
    let reads = 0;
    for (let i = 1; i <= 20; i += 1) while (caps.spend(`203.0.113.${i}`, 1, false)) reads += 1;
    expect(reads).toBe(25);
    expect(caps.spend("203.0.114.1", 1, false)).toBe(true);
    let v6 = 0;
    for (let i = 1; i <= 20; i += 1) while (caps.spend(`2001:db8:7:${i.toString(16)}::1`, 1, false)) v6 += 1;
    expect(v6).toBe(25);
    expect(caps.spend("2001:db8:7:1::99", 1, false)).toBe(false); // the same /64 is the same client
    expect([networkKey("203.0.113.9"), networkKey("2001:db8:7:1::5"), networkKey(null)]).toEqual([
      "203.0.113.0/24",
      "2001:db8:7::/48",
      null,
    ]);
  });

  test("a UTC midnight forgets every count and renews the salt; a full table shares buckets", () => {
    const clock = { t: NOON };
    let salts = 0;
    const caps = createDailyCaps({ caps: SMALL, now: () => clock.t, salt: () => new Uint8Array(32).fill(++salts) });
    caps.spend("203.0.113.9", 10, false);
    expect([caps.spend("203.0.113.9", 1, false), caps.size(), salts]).toEqual([false, 1, 1]);
    clock.t = Date.UTC(2026, 10, 18, 0, 0, 1);
    caps.sweep();
    expect([caps.size(), salts]).toEqual([0, 2]);
    expect(caps.spend("203.0.113.9", 10, false)).toBe(true);
    const full = createDailyCaps({ caps: { ...SMALL, maxKeys: 2, networkReads: 1_000 }, now: () => NOON });
    for (let i = 1; i <= 40; i += 1) full.spend(`198.51.100.${i}`, 1, false);
    expect(full.size()).toBeLessThanOrEqual(2 + 40);
    expect(full.size()).toBeGreaterThan(2);
  });

  test("through the relay: a 429 the site already handles, nothing spent, others untouched, the cache free", async () => {
    const env = { RELAY_CLIENT_DAILY_READS: "3", RELAY_CLIENT_DAILY_SIGNING: "6", RELAY_NETWORK_DAILY_READS: "100" };
    const r = setup({ env, clock: { now: NOON } });
    const me = { "cf-connecting-ip": "203.0.113.9" };
    for (let i = 0; i < 3; i += 1) expect((await r.call("getBalance", [ADDR], me)).status).toBe(200);
    const upstream = r.calls.length;
    const refused = await r.relay(
      new Request("http://relay.test/rpc", {
        method: "POST",
        headers: { "content-type": "application/json", ...me },
        body: JSON.stringify({ jsonrpc: "2.0", id: 7, method: "getBalance", params: [ADDR] }),
      }),
    );
    const body = (await refused.json()) as { id: number; error: { code: number } };
    expect([refused.status, body.id, body.error.code]).toEqual([429, 7, REFUSED.rate]);
    expect(refused.headers.get("retry-after")).toBe(String(12 * 3_600));
    expect(r.calls.length).toBe(upstream);
    // Its signing path is still open, and so is another visitor's read.
    expect((await r.call("getLatestBlockhash", [], me)).status).toBe(200);
    expect((await r.call("getBalance", [ADDR], { "cf-connecting-ip": "198.51.100.7" })).status).toBe(200);
    // A cached answer (another program's account, 1.5 s) costs nothing, so it is served even past the cap.
    const metric = setup({
      env: { RELAY_CLIENT_DAILY_READS: "1" },
      clock: { now: NOON },
      answer: () => ({ result: { context: { slot: 1 }, value: { owner: ADDR, data: ["", "base64"] } } }),
    });
    const read = () => metric.call("getAccountInfo", [ADDR, { encoding: "base64" }], me);
    expect([(await read()).status, (await read()).status, metric.calls.length]).toEqual([200, 200, 1]);
  });

  test("the settings: the defaults, and the environment's positive whole numbers only", () => {
    const base = { RELAY_UPSTREAM_URL: "https://u.test" };
    expect(loadRelayConfig(base).dailyCaps).toEqual(DAILY_CAPS);
    const set = loadRelayConfig({ ...base, RELAY_CLIENT_DAILY_READS: "1000", RELAY_NETWORK_DAILY_SIGNING: "50" });
    expect([set.dailyCaps.clientReads, set.dailyCaps.networkSigning]).toEqual([1_000, 50]);
    for (const bad of ["0", "-1", "1.5", "lots"])
      expect(() => loadRelayConfig({ ...base, RELAY_CLIENT_DAILY_SIGNING: bad })).toThrow("RELAY_CLIENT_DAILY_SIGNING");
  });
});
