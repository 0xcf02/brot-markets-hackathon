/**
 * Purpose: how much fetching the icon service does (Sprint 43 §7.2, item 4, "Limits"): at most 2 fetches at a time and
 *          60 a minute in all; of those, the ones a visitor's request starts (a mint not cached yet) at most 20 a minute
 *          in all, 6 a minute per client and, since the security review (L1), 12 a minute per network, so one IPv6 /48
 *          or IPv4 /24 cannot spread over many client keys. The client and its network are the read API's opaque keys
 *          (`x-brot-client` and `x-brot-network`, salted HMACs of the address and of its /24 or /48,
 *          services/api/src/client-key.ts), counted in memory for the current minute and dropped with it, never
 *          written; a new key counts in one shared bucket once 10,000 are counted in a minute. Since the hardening of
 *          2026-11-17 a request without a key (the read API trusts no client for it: a loopback caller without the
 *          tunnel's header) counts in the global limits alone: before, it counted in one shared bucket of six a minute,
 *          and since every public visitor came that way, one loop over uncached mints starved every visitor's icons.
 *          Over a limit the caller answers with no icon. Pure, with the clock passed in.
 * Version: 0.3.0 (2026-11-17: no per-client bucket without a key; 0.2.0, the security review: the network's own limit)
 * Sprint:  43 (the token beside its ticker); security hardening, 2026-11-17
 */

export type LimitSettings = {
  concurrency: number;
  totalPerMinute: number;
  demandPerMinute: number;
  clientPerMinute: number;
  networkPerMinute: number;
  maxClients: number;
};
export const LIMITS: LimitSettings = {
  concurrency: 2,
  totalPerMinute: 60,
  demandPerMinute: 20,
  clientPerMinute: 6,
  networkPerMinute: 12,
  maxClients: 10_000,
};
const WINDOW_MS = 60_000;
const SHARED = "*shared*";

export type FetchKind = "demand" | "prefetch";
/** A visitor as the read API names it: its client key and its network's key (either may be missing). */
export type Client = { key: string | null; network: string | null };
/** A started fetch's release; call it once the fetch is over, whatever its outcome. */
export type Release = () => void;
export type Limiter = { start(kind: FetchKind, client: Client | null): Release | null; running(): number };

/** A per-minute count by key, a full table sending new keys to the shared bucket; no key is not counted here. */
function bucket(limit: number, maxKeys: number) {
  let counts = new Map<string, number>();
  const keyOf = (key: string) => (counts.has(key) || counts.size < maxKeys ? key : SHARED);
  return {
    reset: () => (counts = new Map()),
    can: (key: string | null) => key === null || (counts.get(keyOf(key)) ?? 0) < limit,
    take: (key: string | null) => {
      if (key !== null) counts.set(keyOf(key), (counts.get(keyOf(key)) ?? 0) + 1);
    },
  };
}

export function createLimiter(settings: LimitSettings = LIMITS, now: () => number = Date.now): Limiter {
  let windowStart = now();
  let total = 0;
  let demand = 0;
  const clients = bucket(settings.clientPerMinute, settings.maxClients);
  const networks = bucket(settings.networkPerMinute, settings.maxClients);
  let running = 0;
  const roll = () => {
    if (now() - windowStart < WINDOW_MS) return;
    windowStart = now();
    total = 0;
    demand = 0;
    clients.reset();
    networks.reset();
  };
  return {
    running: () => running,
    start(kind, client) {
      roll();
      if (running >= settings.concurrency || total >= settings.totalPerMinute) return null;
      if (kind === "demand") {
        const [key, network] = [client?.key ?? null, client?.network ?? null];
        if (demand >= settings.demandPerMinute || !clients.can(key) || !networks.can(network)) return null;
        clients.take(key);
        networks.take(network);
        demand += 1;
      }
      total += 1;
      running += 1;
      let released = false;
      return () => {
        if (!released) running -= 1;
        released = true;
      };
    },
  };
}
