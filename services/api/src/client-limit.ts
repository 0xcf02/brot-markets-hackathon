/**
 * Purpose: the read API's own limit in front of the Crumbs routes (Sprint 34): per client key (client-key.ts), at most
 *          `count` requests in a fixed window of `windowMs`, across the three routes. At most `maxKeys` keys are kept:
 *          past that, a new key is refused rather than the map grown. A key is forgotten once its window has passed.
 *          In memory only; it keeps the salted key, never an address, and logs nothing.
 * Version: 0.1.0
 * Sprint:  34 (the site on v5: Crumbs through the read API)
 */

export type ClientLimit = { count: number; windowMs: number; maxKeys: number };

/** 20 requests a minute per client, 10,000 clients kept [PROP: working values]. */
export const CLIENT_LIMIT: ClientLimit = { count: 20, windowMs: 60_000, maxKeys: 10_000 };

export function createClientLimiter(limit: ClientLimit = CLIENT_LIMIT, now: () => number = Date.now) {
  // Insertion order is window-start order: a key whose window restarts is deleted and set again, so the expired keys
  // are always at the front and a sweep stops at the first live one.
  const windows = new Map<string, { start: number; count: number }>();
  const sweep = (at: number) => {
    for (const [key, w] of windows) {
      if (at - w.start < limit.windowMs) break;
      windows.delete(key);
    }
  };
  return {
    /** Counts one request of `key`; false when it is over its limit, or new while `maxKeys` are kept. */
    take(key: string): boolean {
      const at = now();
      sweep(at);
      const w = windows.get(key);
      if (w) {
        if (w.count >= limit.count) return false;
        w.count += 1;
        return true;
      }
      if (windows.size >= limit.maxKeys) return false;
      windows.set(key, { start: at, count: 1 });
      return true;
    },
    /** How many keys are kept now (for tests). */
    size: () => windows.size,
  };
}
