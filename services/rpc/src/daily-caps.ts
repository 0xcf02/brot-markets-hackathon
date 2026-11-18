/**
 * Purpose: brot-rpc's per-client daily credit caps (security hardening, 2026-11-17). The shared daily budget
 *          (limits.ts) alone let one IP spend the reads' share in about six hours and ten IPs in about 37 minutes,
 *          after which /rpc failed for every visitor, on a provider key the API, indexer and keeper also use (an outage
 *          of that kind happened on 2026-11-11). Now each client (an IPv4 address, an IPv6 /64) and each network (an
 *          IPv4 /24, an IPv6 /48, so one network cannot rotate addresses) may spend at most so many credits a UTC day,
 *          counted apart for the reads and for the signing path (allowlist.ts `signing`: blockhashes, heights,
 *          statuses, simulations, sends), so a client's reads never spend its own signing share, and its signing
 *          calls never spend the budget's signing reserve beyond their own cap. Only calls that reach the upstream
 *          count, as for the budget: a cached answer spends nothing. The keys are salted HMACs of the address, the salt
 *          random and renewed with the counts at each UTC midnight, both in memory only: the address itself still
 *          leaves memory about a minute after its last call (the legal review, R1), and yesterday's counts cannot be
 *          tied to anyone. At most `maxKeys` per table; past that a new key counts in one of 1,024 shared buckets picked
 *          by its hash. Defaults and their arithmetic: `DAILY_CAPS` below and services/rpc/README.md. Pure but for the
 *          clock and the salt it is given.
 * Version: 0.1.0
 * Sprint:  security hardening, 2026-11-17
 */
import { createHmac, randomBytes } from "node:crypto";

import { areaKey, clientKey } from "./limits";

export type DailyCapSettings = {
  /** Credits a client may spend a UTC day on reads, and on the signing path. */
  clientReads: number;
  clientSigning: number;
  /** The same for a whole network (an IPv4 /24, an IPv6 /48). */
  networkReads: number;
  networkSigning: number;
  maxKeys: number;
};

/**
 * The site's real use, read from app/ on 2026-11-17 (credits by allowlist.ts's weights): the heaviest page, the home
 * page with a price slide on screen and a wallet connected, about 36 a minute (the live price every 3 s, the card
 * readings and the opening line every 30 s, the balance every 20 s), so about 2,200 an hour and 52,000 for a tab left
 * visible for 24 hours, plus the win notification's 30 to 100 an hour; a typical 15-minute visit (home, a campaign
 * page, one join) about 760; a first My entries load 300 to 600, over 1,000 for a busy creator. The signing path: a
 * join about 12 (a blockhash, a simulation, two or three heights, the watch's statuses and heights), one that never
 * lands about 45, an opening 60 to 110 (up to 45 finalize polls). Hence, per UTC day:
 * - a client 60,000 reads: one tab visible all day and night, or about 80 typical visits; 5,000 signing: about 400
 *   joins or 45 openings;
 * - a network 150,000 reads (two and a half clients: a household's or a carrier NAT's several people) and 15,000
 *   signing.
 * Against the default budget (500,000, of which 450,000 for reads): one client spends at most 13 % of the reads, one
 * network a third; spending them all takes at least 8 addresses in at least 3 networks, each at least 50 minutes at the
 * token bucket's 20 a second (before: one address in about six hours, ten in 37 minutes). The signing reserve (50,000)
 * takes at least 10 addresses in 4 networks. Scale these with `RELAY_DAILY_BUDGET` when it changes.
 */
export const DAILY_CAPS: DailyCapSettings = {
  clientReads: 60_000,
  clientSigning: 5_000,
  networkReads: 150_000,
  networkSigning: 15_000,
  maxKeys: 50_000,
};

const OVERFLOW = 1_024;
const DAY_MS = 86_400_000;

/** A client's network: an IPv4 address's /24, an IPv6 address's /48; null with no address ("direct"). */
export function networkKey(ip: string | null | undefined): string | null {
  const key = clientKey(ip);
  if (key === "direct") return null;
  if (key.endsWith("::/64")) return areaKey(ip);
  const octets = key.split(".");
  return octets.length === 4 ? `${octets.slice(0, 3).join(".")}.0/24` : key;
}

type Spent = { reads: number; signing: number };
export type DailyCaps = {
  /** Charges `weight` credits to the client and its network, or refuses (charging nothing) when either is over. */
  spend(ip: string | null | undefined, weight: number, signing: boolean): boolean;
  /** Whole seconds until the counts start again (the next UTC midnight), for a Retry-After. */
  resetIn(): number;
  /** Renews the salt and forgets every count once the UTC day has changed; main.ts runs it every ten seconds. */
  sweep(): void;
  size(): number;
};

export function createDailyCaps(o: { caps: DailyCapSettings; now: () => number; salt?: () => Uint8Array }): DailyCaps {
  const fresh = o.salt ?? (() => randomBytes(32));
  let day = -1;
  let salt: Uint8Array = new Uint8Array(0);
  const clients = new Map<string, Spent>();
  const networks = new Map<string, Spent>();
  const roll = () => {
    const today = Math.floor(o.now() / DAY_MS);
    if (today === day) return;
    day = today;
    salt = fresh();
    clients.clear();
    networks.clear();
  };
  const slot = (table: Map<string, Spent>, raw: string) => {
    const mac = createHmac("sha256", salt).update(raw).digest();
    const key = mac.subarray(0, 16).toString("base64url");
    return table.has(key) || table.size < o.caps.maxKeys ? key : `overflow:${mac.readUInt32BE(16) % OVERFLOW}`;
  };
  const fits = (table: Map<string, Spent>, key: string, field: keyof Spent, weight: number, cap: number) =>
    (table.get(key)?.[field] ?? 0) + weight <= cap;
  const charge = (table: Map<string, Spent>, key: string, field: keyof Spent, weight: number) => {
    const spent = table.get(key) ?? { reads: 0, signing: 0 };
    spent[field] += weight;
    table.set(key, spent);
  };
  return {
    spend(ip, weight, signing) {
      roll();
      const field: keyof Spent = signing ? "signing" : "reads";
      const client = slot(clients, clientKey(ip));
      const net = networkKey(ip);
      const network = net === null ? null : slot(networks, net);
      const [clientCap, networkCap] = signing
        ? [o.caps.clientSigning, o.caps.networkSigning]
        : [o.caps.clientReads, o.caps.networkReads];
      if (!fits(clients, client, field, weight, clientCap)) return false;
      if (network !== null && !fits(networks, network, field, weight, networkCap)) return false;
      charge(clients, client, field, weight);
      if (network !== null) charge(networks, network, field, weight);
      return true;
    },
    resetIn: () => Math.max(1, Math.ceil(((Math.floor(o.now() / DAY_MS) + 1) * DAY_MS - o.now()) / 1_000)),
    sweep: roll,
    size: () => clients.size,
  };
}
