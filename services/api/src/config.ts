/**
 * Purpose: the API's settings, read from its environment only: the RPC URL (a secret, so logs show its origin only),
 *          the port and host (loopback by default), the refresh interval, the CORS origin for the site, how many
 *          program transactions a refresh reads for the leaderboard, and the file of wallets left out of it (Sprint
 *          13); the names file and the display price's interval (Sprint 08); K-11's entries switch, `on` unless set
 *          to `off` (Sprint 08's third part); the indexer the read routes forward to (`API_INDEXER_URL`, the founder's
 *          routing answer (a)): loopback only, `off` to stop forwarding. Since Sprint 34, the ledger the Crumbs routes
 *          forward to (`API_LEDGER_URL`): loopback only, `off` (the default) to answer 503; and whether the client's
 *          address is read from Cloudflare's `cf-connecting-ip` (`API_TRUST_CF_CONNECTING_IP`, `off` by default).
 *          Behind the server's Cloudflare tunnel every connection reaches the API from loopback, so without that
 *          switch every visitor would be one client; it is read only when the peer is loopback, and must stay `off`
 *          wherever a loopback caller is not the tunnel (anyone could then name any address in that header). The tunnel
 *          secret (`API_TUNNEL_SECRET_FILE`, a systemd credential, or `API_TUNNEL_SECRET` on a development machine; the
 *          file wins; 32 characters at least) is the value Cloudflare sets as `x-brot-tunnel`: with it, a Crumbs
 *          request without that header is refused, so a local process cannot pose as a visitor. Since Sprint 43, the
 *          icon service the icons route forwards to (`API_ICONS_URL`): loopback only, `off` (the default) to answer 503.
 *          Since Sprint 46, the program build read (`build`, from API_CLUSTER through the SDK's `clusterFromName`).
 *          Since the hardening of 2026-11-17, the API's own rate limit (`API_RATE_PER_SECOND`, `API_BURST` per trusted
 *          client, its network eight clients wide; `API_UNTRUSTED_RATE_PER_SECOND`, `API_UNTRUSTED_BURST` shared by every
 *          request with no client to trust; visitor-gate.ts) and the indexer micro-cache's life (`API_INDEXER_CACHE_MS`).
 * Version: 0.9.0 (Sprint 46: the build, and, on `main`, 2026-11-17: the rate limit, the micro-cache; 0.8.0, Sprint 43:
 *          the icon service's URL; 0.7.0, the review round: the tunnel secret; 0.6.0, Sprint 34: the ledger's URL, the
 *          Cloudflare switch; 0.5.0, the indexer's URL; 0.4.0, the entries switch; 0.3.1, 2b: no CoinGecko settings)
 * Sprint:  08 (indexer and API, hackathon MVP); 34; 43; 46; security hardening, 2026-11-17
 */
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { clusterFromName, type Cluster } from "@brot/sdk/read";

import { INDEXER_CACHE } from "./indexer-cache";
import { GATE, type GateSettings } from "./visitor-gate";

export type ApiConfig = {
  rpcUrl: string;
  host: string;
  port: number;
  refreshMs: number;
  corsOrigin: string;
  cluster: "devnet" | "local";
  /**
   * Sprint 46: the program build the API reads, by the SDK's one mapper (`clusterFromName`): devnet's for both names,
   * since a local cluster runs the default build (`bun run build:program`) [PROP]. Its feed list follows the build; since Sprint 57 (A4) the events it keeps are those of both builds (the SDK's read list).
   */
  build: Cluster;
  /** At most this many program transactions read per refresh for the leaderboard (Sprint 13). */
  historyPerRefresh: number;
  /** The file listing wallets left out of the leaderboard at their owner's request, outside the repository. */
  hiddenFile: string | null;
  /** The RPC the leaderboard's history reads through, when it should not share the snapshot's (a secret too). */
  historyRpcUrl: string | null;
  /** The reviewed account names (Sprint 08): the repository's content/account-names.json unless set. */
  namesFile: string;
  /** How often the display price, Pyth's SOL/USD, is read (Sprint 08), in milliseconds. */
  priceRefreshMs: number;
  /** K-11's switch: false turns /api/v1/health's `entries_allowed` off, whatever the chain says. */
  entriesSwitch: boolean;
  /** The indexer the five read routes forward to, on loopback; null (`off`): they answer 503. */
  indexerUrl: string | null;
  /** Sprint 34: the ledger the Crumbs routes forward to, on loopback; null (`off`, the default): they answer 503. */
  ledgerUrl: string | null;
  /** Sprint 34: read the client's address from `cf-connecting-ip` when the peer is loopback (the tunnel). */
  trustCfConnectingIp: boolean;
  /** The review round: the value Cloudflare sets as `x-brot-tunnel`; null: the loopback rule alone. */
  tunnelSecret: string | null;
  /** Sprint 43: the icon service the icons route forwards to, on loopback; null (`off`, the default): 503. */
  iconsUrl: string | null;
  /** 2026-11-17: the API's own rate limit (visitor-gate.ts). */
  gate: GateSettings;
  /** 2026-11-17: how long an indexer answer is served from memory, in milliseconds (indexer-cache.ts). */
  indexerCacheMs: number;
};

type Env = Record<string, string | undefined>;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);
/** The loopback names as a URL's hostname spells them (an IPv6 address keeps its brackets). */
const LOOPBACK_URL_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]"]);

export function loadApiConfig(
  env: Env = process.env,
  read: (path: string) => string = (path) => readFileSync(path, "utf8"),
): ApiConfig {
  const rpcUrl = env.API_RPC_URL?.trim();
  if (!rpcUrl) throw new Error("API_RPC_URL is not set");
  try {
    new URL(rpcUrl);
  } catch {
    throw new Error("API_RPC_URL is not a URL");
  }
  const host = env.API_HOST?.trim() || "127.0.0.1";
  if (!LOOPBACK.has(host)) throw new Error("API_HOST must be a loopback address");
  return {
    rpcUrl,
    host,
    port: positive(env.API_PORT, 4220, "API_PORT"),
    refreshMs: positive(env.API_REFRESH_MS, 15_000, "API_REFRESH_MS"),
    corsOrigin: env.API_CORS_ORIGIN?.trim() || "*",
    cluster: cluster(env.API_CLUSTER),
    build: clusterFromName(cluster(env.API_CLUSTER) === "local" ? undefined : cluster(env.API_CLUSTER)),
    historyPerRefresh: positive(env.API_HISTORY_PER_REFRESH, 200, "API_HISTORY_PER_REFRESH"),
    hiddenFile: env.API_LEADERBOARD_HIDDEN?.trim() || null,
    historyRpcUrl: url(env.API_HISTORY_RPC_URL, "API_HISTORY_RPC_URL"),
    namesFile:
      env.API_NAMES_FILE?.trim() || fileURLToPath(new URL("../../../content/account-names.json", import.meta.url)),
    priceRefreshMs: positive(env.API_PRICE_REFRESH_MS, 180_000, "API_PRICE_REFRESH_MS"),
    entriesSwitch: onOff(env.API_ENTRIES_ALLOWED, "API_ENTRIES_ALLOWED"),
    indexerUrl: loopbackUrl(env.API_INDEXER_URL, "API_INDEXER_URL", "http://127.0.0.1:4201"),
    ledgerUrl: loopbackUrl(env.API_LEDGER_URL, "API_LEDGER_URL", "off"),
    trustCfConnectingIp: onOff(env.API_TRUST_CF_CONNECTING_IP, "API_TRUST_CF_CONNECTING_IP", "off"),
    tunnelSecret: tunnelSecret(env, read),
    iconsUrl: loopbackUrl(env.API_ICONS_URL, "API_ICONS_URL", "off"),
    gate: {
      ...GATE,
      ratePerSecond: positive(env.API_RATE_PER_SECOND, GATE.ratePerSecond, "API_RATE_PER_SECOND"),
      burst: positive(env.API_BURST, GATE.burst, "API_BURST"),
      untrustedPerSecond: positive(
        env.API_UNTRUSTED_RATE_PER_SECOND,
        GATE.untrustedPerSecond,
        "API_UNTRUSTED_RATE_PER_SECOND",
      ),
      untrustedBurst: positive(env.API_UNTRUSTED_BURST, GATE.untrustedBurst, "API_UNTRUSTED_BURST"),
    },
    indexerCacheMs: positive(env.API_INDEXER_CACHE_MS, INDEXER_CACHE.ttlMs, "API_INDEXER_CACHE_MS"),
  };
}

/** The tunnel secret from its file (the file wins) or the variable; unset is null; a short one stops the start. */
function tunnelSecret(env: Env, read: (path: string) => string): string | null {
  const file = env.API_TUNNEL_SECRET_FILE?.trim();
  const value = file ? read(file).trim() : env.API_TUNNEL_SECRET?.trim();
  if (!value) return null;
  if (value.length < 32) throw new Error("API_TUNNEL_SECRET must be at least 32 characters");
  return value;
}

/** `fallback` unless set; `off` is null; anything but an http URL on loopback stops the start (never quoting it). */
function loopbackUrl(raw: string | undefined, name: string, fallback: string): string | null {
  const text = raw?.trim() || fallback;
  if (text === "off") return null;
  let parsed: URL;
  try {
    parsed = new URL(text);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  if (parsed.protocol !== "http:" || !LOOPBACK_URL_HOSTS.has(parsed.hostname) || parsed.username || parsed.password)
    throw new Error(`${name} must be an http URL on a loopback address, or off`);
  return text;
}

/** `on` or `off` (`fallback` unless set); anything else stops the start, so a typo never flips a switch silently. */
function onOff(raw: string | undefined, name: string, fallback: "on" | "off" = "on"): boolean {
  const value = raw?.trim() || fallback;
  if (value !== "on" && value !== "off") throw new Error(`${name} must be on or off`);
  return value === "on";
}

/** An optional URL: unset or empty is null; anything else must parse. */
function url(raw: string | undefined, name: string): string | null {
  const text = raw?.trim();
  if (!text) return null;
  try {
    new URL(text);
  } catch {
    throw new Error(`${name} is not a URL`);
  }
  return text;
}

function cluster(raw: string | undefined): "devnet" | "local" {
  const value = raw?.trim() || "devnet";
  if (value !== "devnet" && value !== "local") throw new Error("API_CLUSTER must be devnet or local");
  return value;
}

function positive(raw: string | undefined, fallback: number, name: string): number {
  const text = raw?.trim();
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive whole number`);
  return value;
}
