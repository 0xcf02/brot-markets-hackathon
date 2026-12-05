/**
 * Purpose: how long a guess pot's claim has been unreadable (Sprint 53's fix round, red team L3, differential L2, coordinator L1): the keeper's claim
 *          is read from the chain, a read that fails is retried on the ordinary back-off, and after an HOUR of failures the resolution or the
 *          recount goes with the claim 0 (cake-resolve.ts, guess-recount-claim.ts). The counter that measures the hour must outlive what used to
 *          reset it: (1) a cycle that reads no Cake for the pot (the first null read leaves a pot out of the list: pruning forgot its counter, so
 *          the hour began again), (2) the resolution's failures counting against the recount (one counter for two reads: the hour could be
 *          spent before the recount ever failed), (3) a restart (the counter lived in memory only). So: the recount has a key of its own
 *          (`<claim key>:recount`); a counter is forgotten when its pot is seen and no longer counting, or when the pot has been absent for a day
 *          (`UNREAD_KEEP_MS`), never because one cycle did not list it; and, with `KEEPER_RACE_STATE` set, the counters are kept in a file beside
 *          it (`<path>.claims`: a hint, never a fact, of the program's and the cluster's own; one that does not read is ignored with a log
 *          line), so a restart goes on from the hour the failures began. A counter is cleared by a read that works.
 * Version: 0.1.0
 * Sprint:  53 (lane qs: the fix round)
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from "node:fs";

/** A counter whose pot has been absent this long is forgotten: the pot is gone (a pot's passes last 30 days at most, its failures one hour). */
export const UNREAD_KEEP_MS = 86_400_000;

type Unread = { count: number; sinceMs: number };
type Book = { map: Map<string, Unread>; persist: (() => void) | null };
const books = new WeakMap<object, Book>();
const bookOf = (holder: object): Book => books.get(holder) ?? books.set(holder, { map: new Map(), persist: null }).get(holder)!;

/** The recount's own key: the resolution's counter and the recount's are two (differential L2). */
export const recountKey = (claimKey: string): string => `${claimKey}:recount`;
const baseOf = (key: string): string => (key.endsWith(":recount") ? key.slice(0, -":recount".length) : key);

/** A failed read of the pot's entries at `nowMs`: how many in a row, and since when. */
export function noteUnread(holder: object, key: string, nowMs: number) {
  const book = bookOf(holder);
  const now = book.map.get(key) ?? { count: 0, sinceMs: nowMs };
  const next = { count: now.count + 1, sinceMs: now.sinceMs };
  book.map.set(key, next);
  book.persist?.();
  return { count: next.count, forMs: nowMs - next.sinceMs };
}

/** The reads work again (or the pot is done): the resolution's counter and the recount's start again. */
export function clearUnread(holder: object, key: string) {
  const book = bookOf(holder);
  // Both counters, always: `||` stopped at the first one deleted and left the recount's hour running (Sprint 53's delta red team L1).
  const [resolution, recount] = [book.map.delete(key), book.map.delete(recountKey(key))];
  const had = resolution || recount;
  if (had) book.persist?.();
}

/**
 * Forgets the counters of pots that are not `counting`: at once when the pot is in `seen` (listed, no longer counting), after `UNREAD_KEEP_MS` when it
 * is not listed at all (a closed pot, or a cycle that read no Cake for it: its hour goes on meanwhile).
 */
export function pruneUnread(holder: object, counting: ReadonlySet<string>, seen: ReadonlySet<string>, nowMs: number) {
  const book = bookOf(holder);
  let changed = false;
  for (const [key, u] of [...book.map]) {
    const base = baseOf(key);
    if (counting.has(base) || (!seen.has(base) && nowMs - u.sinceMs < UNREAD_KEEP_MS)) continue;
    book.map.delete(key);
    changed = true;
  }
  if (changed) book.persist?.();
}

/** The counters held (a test's window). */
export const unreadHeld = (holder: object): string[] => [...bookOf(holder).map.keys()];

type Meta = { program: string; cluster: string };
type Log = (event: string, fields: Record<string, unknown>) => void;
const VERSION = 1;

/** Keeps `holder`'s counters in `path` (atomic write per change) and loads what it holds; never throws. */
export function keepUnread(holder: object, path: string, meta: Meta, log: Log) {
  const book = bookOf(holder);
  try {
    if (existsSync(path)) {
      const stored = JSON.parse(readFileSync(path, "utf8")) as Partial<Meta> & { version?: number; unread?: Record<string, Unread> };
      if (stored.version !== VERSION || stored.program !== meta.program || stored.cluster !== meta.cluster)
        log("claim-state-ignored", { why: "a file of another version, program or cluster" });
      else
        for (const [k, u] of Object.entries(stored.unread ?? {}))
          if (Number.isInteger(u.count) && Number.isFinite(u.sinceMs)) book.map.set(k, { count: u.count, sinceMs: u.sinceMs });
    }
  } catch (error) {
    log("claim-state-unreadable", { detail: error instanceof Error ? error.message : String(error) });
  }
  book.persist = () => {
    try {
      writeFileSync(`${path}.tmp`, JSON.stringify({ version: VERSION, ...meta, unread: Object.fromEntries(book.map) }), { mode: 0o600 });
      renameSync(`${path}.tmp`, path);
    } catch (error) {
      log("claim-state-unwritable", { detail: error instanceof Error ? error.message : String(error) });
    }
  };
}
