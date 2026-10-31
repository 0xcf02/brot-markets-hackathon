/**
 * Purpose: the keyed API's limits (Sprint 38), sized for the shared server's 2 vCPU, where the read API runs under
 *          `CPUQuota=50%` and the ledger under 25% beside the site, the indexer, the keeper and the relay; every value
 *          [PROP], from the loopback measurement in the session log (services/api/bench/keyed-load.ts). In memory only,
 *          each limiter a fixed window keyed by a salted HMAC (client-limit.ts, with its overflow buckets, so a full
 *          table throttles the keys that share a bucket and never lets one through): per client address (the peer, or
 *          Cloudflare's `cf-connecting-ip` through the tunnel, client-key.ts), per presented key, per key for join
 *          preparations, and in total for every keyed request and for every preparation. Above them the ledger's daily
 *          quota per key. A gate bounds the preparations in flight, each an RPC simulation on the project's RPC budget:
 *          a request past it is refused at once (503 `busy`), never queued.
 * Version: 0.1.0
 * Sprint:  38 (the open API with keys, built switched off)
 */
import type { ClientLimit } from "../client-limit";

const minute = (count: number): ClientLimit => ({ count, windowMs: 60_000, maxKeys: 10_000, overflowBuckets: 1_024 });

export type KeyedLimits = {
  perAddress: ClientLimit;
  perKey: ClientLimit;
  joinsPerKey: ClientLimit;
  total: ClientLimit;
  joinsTotal: ClientLimit;
  /** Join preparations in flight at once, all keys together. */
  joinsInFlight: number;
  /** The longest a preparation may take before the caller is told 504 (its RPC calls finish on their own). */
  joinTimeoutMs: number;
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
  perKey: minute(60),
  joinsPerKey: minute(10),
  total: minute(1_200),
  joinsTotal: minute(20),
  joinsInFlight: 2,
  joinTimeoutMs: 15_000,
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
