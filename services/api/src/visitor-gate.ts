/**
 * Purpose: the read API's own rate limit on /api/v1 (security hardening, 2026-11-17): a token bucket per client and a
 *          wider one per network (its IPv4 /24 or IPv6 /48, `networkMultiple` times the client's), keyed by salted
 *          HMACs of the trusted client (client-key.ts `trustedClientOf`: Cloudflare's `cf-connecting-ip` beside the
 *          tunnel's header), and one global bucket for every request with no client to trust (before Cloudflare's rule
 *          covered every /api/v1/ path, every public visitor; the site's own server on loopback), so no per-client
 *          bucket is ever shared by every visitor. Over a bucket: 429 `rate_limited`, `Retry-After` in whole seconds
 *          until a token is back, `no-store`, the API's CORS. Not counted: `/api/v1/health` (the operator's check, read
 *          from memory), the Crumbs routes and the keyed API, which keep their own per-client limits (crumbs-proxy.ts,
 *          keyed/limits.ts). The rates are config.ts's (`API_RATE_*`), their arithmetic in services/api/README.md. In
 *          memory only, salted keys, never an address: a sweep every ten seconds drops a bucket full again, and at most
 *          `maxKeys` are kept (past them a new key counts in one of 1,024 shared buckets picked by its hash). Logs
 *          nothing. Pure but for the clock and the salt it is given.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { randomBytes } from "node:crypto";

import { clientKeyOf, networkOf, trustedClientOf } from "./client-key";
import { CRUMBS_ROUTE } from "./crumbs-proxy";
import { isKeyedPath } from "./keyed/key";

export type GateSettings = {
  /** Requests a client earns per second, and the most it holds. */
  ratePerSecond: number;
  burst: number;
  /** A network's bucket, this many clients wide. */
  networkMultiple: number;
  /** The one bucket of every request with no client to trust. */
  untrustedPerSecond: number;
  untrustedBurst: number;
  maxKeys: number;
};

/**
 * The site's real use of /api/v1, read from app/ on 2026-11-17: steady, at most about 22 requests a minute (the home
 * page's price chart history, on every carousel move with desktop autoplay), 3 a minute without autoplay, 1 a minute on
 * My entries; in bursts, a home page load about 27 (the campaigns, up to 20 pages of closed campaigns, five activity
 * lists), the leaderboard up to 10 pages, a busy wallet's My entries one closed-campaign request per closed campaign
 * (about 100), and a token picture per card or row in view (, then cached five minutes by the
 * browser). Hence a client earns 5 a second (13 times the steadiest heavy page) and holds 300 (a home load, a busy My
 * entries and their pictures at once); its network 8 clients wide. Every request with no client to trust shares 100 a second and
 * 1,000 at once: while Cloudflare's rule covers /rpc and the Crumbs routes only, that is every public visitor, room for
 * about 270 visitors at the heaviest steady rate or 35 home loads at once; after it, only the site's own server (a
 * shared win's link preview, one request each) and local callers. Every value can be changed in api.env.
 */
export const GATE: GateSettings = {
  ratePerSecond: 5,
  burst: 300,
  networkMultiple: 8,
  untrustedPerSecond: 100,
  untrustedBurst: 1_000,
  maxKeys: 10_000,
};

const OVERFLOW = 1_024;
type Bucket = { tokens: number; at: number };

/** Token buckets by key: `wait` is 0 when one token was taken from every key given, else the seconds to wait. */
function bucketsOf(rate: number, burst: number, maxKeys: number, now: () => number) {
  const map = new Map<string, Bucket>();
  const slot = (key: string) =>
    map.has(key) || map.size < maxKeys
      ? key
      : `overflow:${[...key].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % OVERFLOW, 0)}`;
  const level = (key: string, at: number) => {
    const b = map.get(key);
    return b ? Math.min(burst, b.tokens + ((at - b.at) / 1_000) * rate) : burst;
  };
  return {
    level: (key: string) => level(slot(key), now()),
    wait: (tokens: number) => Math.max(1, Math.ceil((1 - tokens) / rate)),
    take(key: string) {
      const at = now();
      const k = slot(key);
      map.set(k, { tokens: level(k, at) - 1, at });
    },
    sweep() {
      const at = now();
      for (const [key] of map) if (level(key, at) >= burst) map.delete(key);
    },
    size: () => map.size,
  };
}

export type VisitorGate = {
  /** Null when the request may go on; a 429 otherwise. */
  check(request: Request, peer: string | null): Response | null;
  sweep(): void;
  size(): number;
};

export function createVisitorGate(o: {
  settings: GateSettings;
  trustCf: boolean;
  tunnelSecret: string | null;
  cors: string;
  /** Whether the keyed API is mounted (API_KEYS_ENABLED=on): its paths then keep its own limits alone. */
  keyed?: boolean;
  now?: () => number;
  salt?: Uint8Array;
}): VisitorGate {
  const now = o.now ?? Date.now;
  const salt = o.salt ?? randomBytes(32);
  const s = o.settings;
  const clients = bucketsOf(s.ratePerSecond, s.burst, s.maxKeys, now);
  const networks = bucketsOf(s.ratePerSecond * s.networkMultiple, s.burst * s.networkMultiple, s.maxKeys, now);
  const everyone = bucketsOf(s.untrustedPerSecond, s.untrustedBurst, 1, now);
  const refuse = (seconds: number) =>
    new Response(JSON.stringify({ error: { code: "rate_limited", message: "Too many requests: try again shortly" } }), {
      status: 429,
      headers: {
        "content-type": "application/json",
        "access-control-allow-origin": o.cors,
        "cache-control": "no-store",
        "retry-after": String(seconds),
      },
    });
  return {
    check(request, peer) {
      const path = new URL(request.url).pathname;
      if (path === "/api/v1/health" || CRUMBS_ROUTE.test(path) || (o.keyed === true && isKeyedPath(path))) return null;
      const address = trustedClientOf(request, peer, { trustCf: o.trustCf, tunnelSecret: o.tunnelSecret });
      if (address === null) {
        const tokens = everyone.level("*");
        if (tokens < 1) return refuse(everyone.wait(tokens));
        everyone.take("*");
        return null;
      }
      const client = clientKeyOf(address, salt);
      const network = clientKeyOf(networkOf(address), salt);
      const [mine, ours] = [clients.level(client), networks.level(network)];
      if (mine < 1) return refuse(clients.wait(mine));
      if (ours < 1) return refuse(networks.wait(ours));
      clients.take(client);
      networks.take(network);
      return null;
    },
    sweep: () => (clients.sweep(), networks.sweep(), everyone.sweep()),
    size: () => clients.size() + networks.size(),
  };
}
