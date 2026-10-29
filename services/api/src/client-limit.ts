/**
 * Purpose: the read API's own limit in front of the Crumbs routes (Sprint 34): per key, at most `count` requests in a
 *          fixed window of `windowMs`. At most `maxKeys` keys are kept: past that, a new key counts in one of
 *          `overflowBuckets` shared buckets picked by a salted hash, as the ledger's limiter does, so a flood of new
 *          keys throttles only the keys that share its buckets, never every new client at once (the review round: a
 *          blanket refusal let one /48 lock every new visitor out). A key is forgotten once its window has passed, on
 *          the next request or by a sweep every window (an unref'd timer: a quiet process forgets within a window). In
 *          memory only; it keeps salted keys, never an address, and logs nothing. Two run in front of the routes: one
 *          per client (client-key.ts) and a coarser one per network (an IPv6 /48 or an IPv4 /24).
 * Version: 0.2.0 (the review round: overflow buckets, the sweep timer, can-then-take; 0.1.0, Sprint 34)
 * Sprint:  34 (the site on v5: Crumbs through the read API)
 */
import { createHmac, randomBytes } from "node:crypto";

export type ClientLimit = { count: number; windowMs: number; maxKeys: number; overflowBuckets: number };

/** 20 requests a minute per client, 10,000 clients kept, 1,024 shared buckets past them [PROP: working values]. */
export const CLIENT_LIMIT: ClientLimit = { count: 20, windowMs: 60_000, maxKeys: 10_000, overflowBuckets: 1_024 };

/** 200 requests a minute per IPv6 /48 or IPv4 /24, the same table bounds [PROP: working values]. */
export const NETWORK_LIMIT: ClientLimit = { count: 200, windowMs: 60_000, maxKeys: 10_000, overflowBuckets: 1_024 };

export type ClientLimiter = {
  /** Whether one more request of `key` would be allowed now; counts nothing. */
  can(key: string): boolean;
  /** Counts one request of `key`; false when it is over its limit (then nothing is counted). */
  take(key: string): boolean;
  /** Forgets every key whose window has passed. */
  sweep(): void;
  /** Stops the sweep timer. */
  stop(): void;
  /** How many keys are kept now, overflow buckets included (for tests). */
  size(): number;
};

export function createClientLimiter(
  limit: ClientLimit = CLIENT_LIMIT,
  now: () => number = Date.now,
  o: { salt?: Uint8Array; sweepTimer?: boolean } = {},
): ClientLimiter {
  // Insertion order is window-start order: a key whose window restarts is deleted and set again, so the expired keys
  // are always at the front and a sweep stops at the first live one.
  const windows = new Map<string, { start: number; count: number }>();
  const salt = o.salt ?? randomBytes(16);
  const sweepAt = (at: number) => {
    for (const [key, w] of windows) {
      if (at - w.start < limit.windowMs) break;
      windows.delete(key);
    }
  };
  /** The key a request counts under: its own while kept or while there is room, else its overflow bucket. */
  const slotOf = (key: string) =>
    windows.has(key) || windows.size < limit.maxKeys
      ? key
      : `overflow:${createHmac("sha256", salt).update(key).digest().readUInt32BE(0) % limit.overflowBuckets}`;
  const can = (key: string) => {
    sweepAt(now());
    return (windows.get(slotOf(key))?.count ?? 0) < limit.count;
  };
  const timer = o.sweepTimer === false ? null : setInterval(() => sweepAt(now()), limit.windowMs);
  timer?.unref?.();
  return {
    can,
    take(key) {
      if (!can(key)) return false;
      const slot = slotOf(key);
      const w = windows.get(slot);
      if (w) w.count += 1;
      else windows.set(slot, { start: now(), count: 1 });
      return true;
    },
    sweep: () => sweepAt(now()),
    stop: () => {
      if (timer) clearInterval(timer);
    },
    size: () => windows.size,
  };
}
