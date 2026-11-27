/**
 * Purpose: brot-rpc's settings, read from its environment only (TP §3.5, T14; Sprint 08): the upstream RPC of its own
 *          account (a secret: logs never show it), a loopback bind (port 4202, behind the tunnel's `/rpc` route), the
 *          body limit (8 KB), the weighted token bucket per IP and per IPv6 /64, the daily credit budget, the account
 *          cache's lifetime, an optional CORS origin (never "*"), the countries whose joins and openings are refused
 *          (`GEO_BLOCK_COUNTRIES`): empty by default, so nothing is blocked until the founder names some (K-11, C-11),
 *          and the secret header the tunnel adds. The two secrets (the upstream URL, the tunnel's value) are read from
 *          systemd credential files (`*_FILE`), as T13 asks, or from the variable itself on a development machine.
 *          Since Sprint 37 (lane s37c), the USDC mints whose account a payer may open through the relay
 *          (`RELAY_USDC_MINTS`, base58, comma-separated): none by default, so no such account is opened here until the
 *          USDC switch's runbook sets the config's mint (deploy/vps/runbooks/switch-usdc.md); on mainnet Circle's only.
 *          Since the hardening of 2026-11-17, each client's and each network's daily credit caps, reads and signing
 *          apart (`RELAY_CLIENT_DAILY_READS`, `_SIGNING`, `RELAY_NETWORK_DAILY_READS`, `_SIGNING`; daily-caps.ts).
 * Version: 0.4.0 (2026-11-17: the daily caps; 0.3.0, Sprint 37 lane s37c: the USDC mints; 0.2.0, credentials from files)
 * Sprint:  08 (indexer, API, relay and points); 37 (lane s37c); security hardening, 2026-11-17
 */
import { readFileSync } from "node:fs";

import { USDC_MAINNET_MINT } from "@brot/sdk/read";

import { DAILY_CAPS, type DailyCapSettings } from "./daily-caps";

/** mainnet-beta's genesis hash (`getGenesisHash`; scripts/validator/clusters.ts records the same). */
export const MAINNET_GENESIS = "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d";

/**
 * Why `mints` may not be carried on the cluster of `genesis`, or null (the fix round, red team 4): on mainnet only
 * Circle's USDC (`USDC_MAINNET_MINT`). main.ts reads the upstream's genesis at start when any mint is set, and refuses
 * to start on this answer, or when the genesis cannot be read.
 */
export function mintsProblem(genesis: string | null, mints: ReadonlySet<string>): string | null {
  if (mints.size === 0) return null;
  if (genesis === null) return "RELAY_USDC_MINTS is set, but the upstream's genesis hash could not be read";
  const others = [...mints].filter((m) => m !== USDC_MAINNET_MINT);
  if (genesis === MAINNET_GENESIS && others.length > 0)
    return `RELAY_USDC_MINTS on mainnet takes Circle's USDC only (${USDC_MAINNET_MINT}), not ${others.join(", ")}`;
  return null;
}

export type RelayConfig = {
  upstreamUrl: string;
  host: string;
  port: number;
  /** null: no CORS header, for a relay served on the site's own origin. */
  corsOrigin: string | null;
  bodyMax: number;
  /** Credits a client earns per second, and the most it can hold. */
  ratePerSecond: number;
  burst: number;
  /** Credits the relay spends upstream per UTC day, every client together. */
  dailyBudget: number;
  /** Credits one client and one network may spend per UTC day, reads and signing apart (daily-caps.ts). */
  dailyCaps: DailyCapSettings;
  cacheMs: number;
  /** Pyth's price accounts: rewritten every 75–90 s on devnet, read every 3 s by each open home page (accounts.ts). */
  priceCacheMs: number;
  upstreamTimeoutMs: number;
  /** Two-letter country codes, upper case, as Cloudflare's CF-IPCountry sends them. */
  geoBlock: ReadonlySet<string>;
  /** The value Cloudflare adds as `x-brot-tunnel` to every /rpc request; null: any local caller is trusted. */
  tunnelSecret: string | null;
  /** The mints of `CreateIdempotent` the relay carries (shapes.ts); empty: none. */
  usdcMints: ReadonlySet<string>;
};

type Env = Record<string, string | undefined>;
const LOOPBACK = new Set(["127.0.0.1", "localhost", "::1"]);

/**
 * A secret from the file `NAME_FILE` names (a systemd credential, root-owned, read once: T13, the security review's
 * M6), or from `NAME` itself on a development machine; the file wins.
 */
function secret(env: Env, name: string, read: (path: string) => string): string | undefined {
  const file = env[`${name}_FILE`]?.trim();
  return file ? read(file).trim() : env[name]?.trim();
}

export function loadRelayConfig(
  env: Env = process.env,
  read = (path: string) => readFileSync(path, "utf8"),
): RelayConfig {
  const upstreamUrl = secret(env, "RELAY_UPSTREAM_URL", read);
  if (!upstreamUrl) throw new Error("RELAY_UPSTREAM_URL is not set");
  try {
    new URL(upstreamUrl);
  } catch {
    throw new Error("RELAY_UPSTREAM_URL is not a URL");
  }
  const host = env.RELAY_HOST?.trim() || "127.0.0.1";
  if (!LOOPBACK.has(host)) throw new Error("RELAY_HOST must be a loopback address");
  return {
    upstreamUrl,
    host,
    port: whole(env.RELAY_PORT, 4202, "RELAY_PORT"),
    corsOrigin: origin(env.RELAY_CORS_ORIGIN),
    bodyMax: whole(env.RELAY_BODY_MAX, 8_192, "RELAY_BODY_MAX"),
    ratePerSecond: whole(env.RELAY_RATE_PER_SECOND, 20, "RELAY_RATE_PER_SECOND"),
    burst: whole(env.RELAY_BURST, 120, "RELAY_BURST"),
    dailyBudget: whole(env.RELAY_DAILY_BUDGET, 500_000, "RELAY_DAILY_BUDGET"),
    dailyCaps: {
      clientReads: whole(env.RELAY_CLIENT_DAILY_READS, DAILY_CAPS.clientReads, "RELAY_CLIENT_DAILY_READS"),
      clientSigning: whole(env.RELAY_CLIENT_DAILY_SIGNING, DAILY_CAPS.clientSigning, "RELAY_CLIENT_DAILY_SIGNING"),
      networkReads: whole(env.RELAY_NETWORK_DAILY_READS, DAILY_CAPS.networkReads, "RELAY_NETWORK_DAILY_READS"),
      networkSigning: whole(env.RELAY_NETWORK_DAILY_SIGNING, DAILY_CAPS.networkSigning, "RELAY_NETWORK_DAILY_SIGNING"),
      maxKeys: DAILY_CAPS.maxKeys,
    },
    cacheMs: whole(env.RELAY_CACHE_MS, 1_500, "RELAY_CACHE_MS"),
    priceCacheMs: whole(env.RELAY_PRICE_CACHE_MS, 15_000, "RELAY_PRICE_CACHE_MS"),
    upstreamTimeoutMs: whole(env.RELAY_UPSTREAM_TIMEOUT_MS, 10_000, "RELAY_UPSTREAM_TIMEOUT_MS"),
    geoBlock: countries(env.GEO_BLOCK_COUNTRIES),
    tunnelSecret: tunnel(secret(env, "RELAY_TUNNEL_SECRET", read)),
    usdcMints: mints(env.RELAY_USDC_MINTS),
  };
}

/** One origin or none: "*" would let any site spend its visitors' share of the relay (the security review, L3). */
function origin(raw: string | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;
  if (value === "*") throw new Error("RELAY_CORS_ORIGIN must name one origin, never *");
  return value;
}

function tunnel(value: string | undefined): string | null {
  if (!value) return null;
  if (value.length < 32) throw new Error("RELAY_TUNNEL_SECRET must be at least 32 characters");
  return value;
}

/** "BR, us" → {"BR", "US"}; anything but two letters stops the start, so a typo is caught, not run. */
function countries(raw: string | undefined): ReadonlySet<string> {
  const list = (raw ?? "")
    .split(",")
    .map((c) => c.trim().toUpperCase())
    .filter(Boolean);
  for (const code of list)
    if (!/^[A-Z]{2}$/.test(code)) throw new Error(`GEO_BLOCK_COUNTRIES: "${code}" is not a country code`);
  return new Set(list);
}

/** Base58 addresses, comma-separated; anything else stops the start. */
function mints(raw: string | undefined): ReadonlySet<string> {
  const list = (raw ?? "")
    .split(",")
    .map((m) => m.trim())
    .filter(Boolean);
  for (const mint of list)
    if (!/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(mint)) throw new Error(`RELAY_USDC_MINTS: "${mint}" is not an address`);
  return new Set(list);
}

function whole(raw: string | undefined, fallback: number, name: string): number {
  const text = raw?.trim();
  if (!text) return fallback;
  const value = Number(text);
  if (!Number.isInteger(value) || value <= 0) throw new Error(`${name} must be a positive whole number`);
  return value;
}
