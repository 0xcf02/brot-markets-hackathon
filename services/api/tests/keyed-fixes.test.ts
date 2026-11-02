/**
 * Purpose: the keyed API after Sprint 38's fix round, against a fake ledger: a missing or malformed key counts in its
 *          own small bucket and never spends an accepted key's budget; the total is charged only after the ledger
 *          accepts a key; the per-network limit (an IPv4 /24); the per-second cap in front of the ledger; refused reads
 *          never reach the ledger (no quota spent); a throw answers the keyed 500 without the public CORS; `vary:
 *          authorization`; the Bearer scheme in any case; a tunnel header of another length refused without a throw;
 *          and the start refused, naming the setting, when the switch is on and the secret, the ledger, Cloudflare's
 *          address or the tunnel secret is missing. Filter: `bun test services/api -t "keyed API, the fix round"`.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off; its fix round)
 */
import { describe, expect, test } from "bun:test";

import { loadKeyedConfig } from "../src/keyed/config";
import { fakeLedger, KEY, keyedApi, minute, OPEN, SMALL } from "./keyed-kit";

const code = async (r: Response) => [r.status, ((await r.json()) as { error?: { code: string } }).error?.code ?? "ok"];
const SECRET = "s".repeat(48);

describe("keyed API, the fix round", () => {
  test("missing keys count in their own bucket; the total is charged only once the ledger accepts", async () => {
    const f = fakeLedger({ [KEY("a")]: 100 });
    const api = keyedApi({ ledger: f.ledger, limits: { ...SMALL, preAuth: minute(2), total: minute(2) } });
    expect(await code(await api("/api/v1/keyed/pools", { key: null }))).toEqual([401, "missing_key"]);
    expect(await code(await api("/api/v1/keyed/pools", { key: "nonsense" }))).toEqual([401, "missing_key"]);
    expect(await code(await api("/api/v1/keyed/pools", { key: null }))).toEqual([429, "rate_limited"]);
    for (const c of ["b", "c", "d"])
      expect(await code(await api("/api/v1/keyed/pools", { key: KEY(c) }))).toEqual([401, "invalid_key"]);
    expect(await code(await api("/api/v1/keyed/pools", { key: KEY("a") }))).toEqual([200, "ok"]);
    expect(await code(await api("/api/v1/keyed/pools", { key: KEY("a") }))).toEqual([200, "ok"]);
    expect(await code(await api("/api/v1/keyed/pools", { key: KEY("a") }))).toEqual([429, "rate_limited"]);
  });

  test("the per-network limit: an IPv4 /24 counted together", async () => {
    const api = keyedApi({
      ledger: fakeLedger({ [KEY("a")]: 100 }).ledger,
      limits: { ...SMALL, perNetwork: minute(2) },
    });
    for (const peer of ["192.0.2.1", "192.0.2.2"])
      expect((await api("/api/v1/keyed/pools", { key: KEY("a"), peer })).status).toBe(200);
    expect((await api("/api/v1/keyed/pools", { key: KEY("a"), peer: "192.0.2.3" })).status).toBe(429);
    expect((await api("/api/v1/keyed/pools", { key: KEY("a"), peer: "192.0.3.1" })).status).toBe(200);
  });

  test("at most so many questions to the ledger a second", async () => {
    const f = fakeLedger({ [KEY("a")]: 100 });
    const api = keyedApi({ ledger: f.ledger, limits: { ...SMALL, ledgerPerSecond: 2 } });
    await api("/api/v1/keyed/pools", { key: KEY("a") });
    await api("/api/v1/keyed/pools", { key: KEY("a") });
    const third = await api("/api/v1/keyed/pools", { key: KEY("a") });
    expect([third.status, third.headers.get("retry-after")]).toEqual([429, "1"]);
    expect(f.state.calls).toBe(2);
  });

  test("a refused read never reaches the ledger: no quota is spent", async () => {
    const f = fakeLedger({ [KEY("a")]: 100 });
    const api = keyedApi({ ledger: f.ledger });
    for (const [path, method] of [
      ["/api/v1/keyed/pools?x=1", "GET"],
      ["/api/v1/keyed/results?state=open", "GET"],
      [`/api/v1/keyed/campaigns/${"1".repeat(31)}Z`, "GET"],
      [`/api/v1/keyed/campaigns/${OPEN}?x=1`, "GET"],
      ["/api/v1/keyed/nothing", "GET"],
      ["/api/v1/keyed/pools", "POST"],
    ])
      expect((await api(path!, { key: KEY("a"), method })).status).toBeGreaterThanOrEqual(400);
    expect(f.state.calls).toBe(0);
  });

  test("a throw is the keyed 500, without the public CORS; vary; the scheme in any case; a short tunnel header", async () => {
    const broken = keyedApi({ ledger: async () => Promise.reject(new Error("boom")) });
    const r = await broken("/api/v1/keyed/pools", { key: KEY("a") });
    expect(await code(r)).toEqual([500, "internal"]);
    expect(r.headers.get("access-control-allow-origin")).toBeNull();
    expect(r.headers.get("vary")).toBe("authorization");
    const api = keyedApi({ ledger: fakeLedger({ [KEY("a")]: 100 }).ledger });
    for (const scheme of ["bearer", "BEARER", "Bearer"]) {
      const ok = await api("/api/v1/keyed/pools", { headers: { authorization: `${scheme} ${KEY("a")}` } });
      expect([ok.status, ok.headers.get("vary")]).toEqual([200, "authorization"]);
    }
    const tunnelled = keyedApi({ ledger: fakeLedger({ [KEY("a")]: 100 }).ledger, tunnelSecret: "t".repeat(40) });
    expect(
      await code(await tunnelled("/api/v1/keyed/pools", { key: KEY("a"), headers: { "x-brot-tunnel": "t" } })),
    ).toEqual([403, "not_tunnel"]);
  });

  test("on, the start is refused without the secret, the ledger, Cloudflare's address or the tunnel secret", () => {
    const api = { ledgerUrl: "http://127.0.0.1:4203", trustCfConnectingIp: true, tunnelSecret: "t".repeat(40) };
    const on = { API_KEYS_ENABLED: "on", API_KEYS_SECRET: SECRET };
    expect(loadKeyedConfig(api, { API_KEYS_ENABLED: "off" })).toEqual({ enabled: false });
    expect(loadKeyedConfig(api, on)).toEqual({ enabled: true, secret: SECRET });
    expect(
      loadKeyedConfig(api, { API_KEYS_ENABLED: "on", API_KEYS_SECRET_FILE: "/run/x" }, () => `${SECRET}\n`),
    ).toEqual({
      enabled: true,
      secret: SECRET,
    });
    expect(() => loadKeyedConfig(api, { API_KEYS_ENABLED: "on" })).toThrow("API_KEYS_SECRET_FILE is not set");
    expect(() => loadKeyedConfig(api, { ...on, API_KEYS_SECRET: "short" })).toThrow("at least 32 characters");
    expect(() => loadKeyedConfig({ ...api, ledgerUrl: null }, on)).toThrow("API_LEDGER_URL is off");
    expect(() => loadKeyedConfig({ ...api, trustCfConnectingIp: false }, on)).toThrow("API_TRUST_CF_CONNECTING_IP");
    expect(() => loadKeyedConfig({ ...api, tunnelSecret: null }, on)).toThrow("API_TUNNEL_SECRET_FILE");
  });
});
