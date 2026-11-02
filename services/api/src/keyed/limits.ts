/**
 * Purpose: the keyed API's limits (Sprint 38), sized for the shared server's 2 vCPU, where the read API runs under
 *          `CPUQuota=50%` and the ledger under 25% beside the site, the indexer, the keeper and the relay; every value
 *          [PROP], from the loopback measurement in the session log (services/api/bench/keyed-load.ts). In memory only,
 *          each limiter a fixed window keyed by a salted HMAC (client-limit.ts, with its overflow buckets, so a full
 *          table throttles the keys that share a bucket and never lets one through). Before the key is known: per
 *          client address (the peer, or Cloudflare's `cf-connecting-ip` through the tunnel, client-key.ts) and per
 *          network (an IPv4 /24, an IPv6 /48), and a small bucket of its own for a missing or malformed key, which never
 *          touches an accepted key's budget. Per presented key; per key and in total for join preparations, with a gate
 *          on those in flight (each an RPC simulation on the project's RPC budget: refused at once, 503 `busy`, never
 *          queued). A per-second cap in front of the ledger (150 a second, under the ledger's own 200), and the total of
 *          every accepted request, charged only once the ledger has accepted the key (the fix round). Above them the
 *          ledger's daily quota per key.
 * Version: 0.2.0 (the fix round: the network limit, the pre-auth bucket, the per-second cap, the total after the ledger)
 * Sprint:  38 (the open API with keys, built switched off)
 */
import type { ClientLimit } from "../client-limit";

const minute = (count: number): ClientLimit => ({ count, windowMs: 60_000, maxKeys: 10_000, overflowBuckets: 1_024 });

export type KeyedLimits = {
  perAddress: ClientLimit;
  perNetwork: ClientLimit;
  /** Every request with no key or a malformed one, all clients together. */
  preAuth: ClientLimit;
  perKey: ClientLimit;
  joinsPerKey: ClientLimit;
  /** Every request whose key the ledger accepted, all keys together. */
  total: ClientLimit;
  joinsTotal: ClientLimit;
  /** Join preparations in flight at once, all keys together. */
  joinsInFlight: number;
  /** The longest a preparation may take: then its RPC calls are aborted, its gate released and the caller told 504. */
  joinTimeoutMs: number;
  /** Questions to the ledger per second, all keys together. */
  ledgerPerSecond: number;
};

/**
 * Measured on loopback (2026-10-31, the development machine, not the server): a keyed list of 50 costs the API and the
 * ledger together 1.2 to 1.4 ms of CPU (about 450 to 500 a second, bounded by the ledger's per-request commit), one
 * campaign 0.44 ms, an unknown key's refusal 0.25 ms. `total` at 20 a second is then about 3% of one vCPU, a wide margin
 * for the server's slower cores and its other services. A preparation reads the chain about eight times, so `joinsTotal`
 * (20 a minute, under 3 RPC calls a second) and two in flight keep the snapshot's share of the RPC budget.
 */
export const KEYED_LIMITS: KeyedLimits = {
  perAddress: minute(120),
  perNetwork: minute(600),
  preAuth: minute(120),
  perKey: minute(60),
  joinsPerKey: minute(10),
  total: minute(1_200),
  joinsTotal: minute(20),
  joinsInFlight: 2,
  joinTimeoutMs: 15_000,
  ledgerPerSecond: 150,
};

export type Gate = { enter(): boolean; leave(): void; inFlight(): number };

/** At most `max` holders at once; `enter` is false when full (nothing waits). */
export function createGate(max: number): Gate {
  let held = 0;
  return {
    enter: () => (held < max ? ((held += 1), true) : false),
    leave: () => {
      held = Math.max(0, held - 1);
    },
    inFlight: () => held,
  };
}

/** At most `max` takes per second of `now` (milliseconds). */
export function createPerSecond(max: number, now: () => number) {
  let [second, count] = [-1, 0];
  return {
    take(): boolean {
      const s = Math.floor(now() / 1_000);
      if (s !== second) [second, count] = [s, 0];
      if (count >= max) return false;
      count += 1;
      return true;
    },
  };
}

/** A function that runs once, however often it is called (a gate's release). */
export function once(work: () => void): () => void {
  let done = false;
  return () => {
    if (done) return;
    done = true;
    work();
  };
}
