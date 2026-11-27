/**
 * Purpose: the read API's settings: the refusals (no RPC URL, a public bind, an unknown cluster) and the defaults,
 *          since Sprint 13 the leaderboard's and since Sprint 08's second part the names file and the display price's
 *          interval (a Pyth price every 3 minutes); since the third part, K-11's entries switch (on, off, nothing else)
 *          and the indexer's URL (loopback http only, or off; a refusal never quotes it). Moved from api.test.ts. Since
 *          Sprint 34, the ledger's URL (the same rules, off by default) and the Cloudflare switch (off by default);
 *          since the review round, the tunnel secret (its file first, 32 characters at least); since 2026-11-17 the
 *          rate limit's and the micro-cache's defaults.
 * Version: 0.8.0 (2026-11-17: the rate limit, the micro-cache; 0.7.0, Sprint 43: the icon service's URL; 0.6.0, the review round: the tunnel secret; 0.5.0, Sprint 34: the ledger, the Cloudflare switch; 0.4.0, the indexer's URL; 0.3.0, the entries switch)
 * Sprint:  08 (indexer and API); 34; 43; security hardening, 2026-11-17
 */
import { describe, expect, test } from "bun:test";

import { loadApiConfig } from "../src/config";
import { GATE } from "../src/visitor-gate";

describe("config", () => {
  test("needs the RPC URL; refuses a non-loopback host and an unknown cluster", () => {
    expect(() => loadApiConfig({})).toThrow("API_RPC_URL is not set");
    expect(() => loadApiConfig({ API_RPC_URL: "https://rpc.example.test", API_HOST: "0.0.0.0" })).toThrow("loopback");
    expect(() => loadApiConfig({ API_RPC_URL: "https://rpc.example.test", API_CLUSTER: "mainnet" })).toThrow(
      "devnet or local",
    );
  });

  test("defaults: loopback 4220, 15 s refresh, any origin (read-only), devnet, 200 history reads a refresh", () => {
    const c = loadApiConfig({ API_RPC_URL: "https://rpc.example.test" });
    expect(c).toEqual({
      rpcUrl: "https://rpc.example.test",
      host: "127.0.0.1",
      port: 4220,
      refreshMs: 15_000,
      corsOrigin: "*",
      cluster: "devnet",
      // Sprint 46: the build read, by the SDK's one mapper; a local cluster runs the default (devnet) build.
      build: "devnet",
      historyPerRefresh: 200,
      hiddenFile: null,
      historyRpcUrl: null,
      // Sprint 08: the repository's names file and a Pyth price every 3 minutes.
      namesFile: expect.stringMatching(/content\/account-names\.json$/),
      priceRefreshMs: 180_000,
      // Sprint 08's third part: K-11's switch is on unless the operator turns it off.
      entriesSwitch: true,
      // The founder's routing answer (a): the indexer's routes forward to its loopback port.
      indexerUrl: "http://127.0.0.1:4201",
      // Sprint 34: the Crumbs routes are off until the operator names the ledger; Cloudflare's header is not trusted.
      ledgerUrl: null,
      trustCfConnectingIp: false,
      // Sprint 43: the icons route is off until the operator names the icon service.
      iconsUrl: null,
      // The review round: no tunnel secret unless one is named.
      tunnelSecret: null,
      // The hardening of 2026-11-17: the API's own rate limit and the indexer micro-cache (edge.test.ts).
      gate: GATE,
      indexerCacheMs: 2_000,
    });
  });

  test("the indexer's URL: loopback http only, or off; a refusal never quotes the URL", () => {
    const base = { API_RPC_URL: "https://rpc.example.test" };
    const at = (value: string) => loadApiConfig({ ...base, API_INDEXER_URL: value }).indexerUrl;
    expect(at("off")).toBeNull();
    expect(at("http://localhost:4301")).toBe("http://localhost:4301");
    expect(at("http://[::1]:4201")).toBe("http://[::1]:4201");
    for (const bad of [
      "http://10.0.0.5:4201",
      "https://127.0.0.1:4201",
      "http://user:placeholder@127.0.0.1:4201",
      "nope",
    ]) {
      expect(() => at(bad)).toThrow("API_INDEXER_URL");
      expect(() => at(bad)).not.toThrow(bad);
    }
  });

  test("the entries switch is on or off; anything else stops the start", () => {
    const base = { API_RPC_URL: "https://rpc.example.test" };
    expect(loadApiConfig({ ...base, API_ENTRIES_ALLOWED: "off" }).entriesSwitch).toBe(false);
    expect(loadApiConfig({ ...base, API_ENTRIES_ALLOWED: "on" }).entriesSwitch).toBe(true);
    expect(() => loadApiConfig({ ...base, API_ENTRIES_ALLOWED: "false" })).toThrow("API_ENTRIES_ALLOWED");
  });

  test("Sprint 34: the ledger's URL is loopback http only, or off; the Cloudflare switch is on or off", () => {
    const base = { API_RPC_URL: "https://rpc.example.test" };
    const at = (value: string) => loadApiConfig({ ...base, API_LEDGER_URL: value }).ledgerUrl;
    expect(at("off")).toBeNull();
    expect(at("http://127.0.0.1:4230")).toBe("http://127.0.0.1:4230");
    for (const bad of ["http://10.0.0.5:4230", "https://127.0.0.1:4230", "nope"]) {
      expect(() => at(bad)).toThrow("API_LEDGER_URL");
      expect(() => at(bad)).not.toThrow(bad);
    }
    const cf = (value: string) => loadApiConfig({ ...base, API_TRUST_CF_CONNECTING_IP: value }).trustCfConnectingIp;
    expect([cf("on"), cf("off")]).toEqual([true, false]);
    expect(() => cf("yes")).toThrow("API_TRUST_CF_CONNECTING_IP");
  });

  test("Sprint 43: the icon service's URL is loopback http only, or off (the default)", () => {
    const at = (value: string) =>
      loadApiConfig({ API_RPC_URL: "https://rpc.example.test", API_ICONS_URL: value }).iconsUrl;
    expect([at("off"), at("http://127.0.0.1:4204")]).toEqual([null, "http://127.0.0.1:4204"]);
    for (const bad of ["http://10.0.0.5:4204", "https://127.0.0.1:4204", "nope"])
      expect(() => at(bad)).toThrow("API_ICONS_URL");
  });

  test("the review round: the tunnel secret from its file, which wins, or the variable; a short one stops the start", () => {
    const base = { API_RPC_URL: "https://rpc.example.test" };
    const long = "s".repeat(40);
    const files: Record<string, string> = { "/run/credentials/api-tunnel": `${"f".repeat(40)}\n` };
    const read = (path: string) => files[path] ?? "";
    expect(loadApiConfig(base, read).tunnelSecret).toBeNull();
    expect(loadApiConfig({ ...base, API_TUNNEL_SECRET: long }, read).tunnelSecret).toBe(long);
    const both = { ...base, API_TUNNEL_SECRET: long, API_TUNNEL_SECRET_FILE: "/run/credentials/api-tunnel" };
    expect(loadApiConfig(both, read).tunnelSecret).toBe("f".repeat(40));
    expect(loadApiConfig({ ...base, API_TUNNEL_SECRET_FILE: "" }, read).tunnelSecret).toBeNull();
    expect(() => loadApiConfig({ ...base, API_TUNNEL_SECRET: "short-value" }, read)).toThrow("at least 32");
    expect(() => loadApiConfig({ ...base, API_TUNNEL_SECRET: "short-value" }, read)).not.toThrow("short-value");
  });
});
