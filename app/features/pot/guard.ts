/**
 * Purpose: the pot join's retry guard that survives a reload (A-9; Sprint 50, the fix round after the privacy review): the entry
 *          total a join was signed against, kept before the wallet sees the transaction, so a join whose answer never came,
 *          sent again after the page was closed and opened, cannot add a second entry: the retry passes the saved total, and a
 *          join that did land makes `preparePotJoin` refuse it (`EntryTotalMismatch`). The record is copied from
 *          `entry/retry-guard.ts`: `{ total, state, savedAt }` under a key of the program id, the wallet, the pot, THAT
 *          OPENING (a pot's address is opened again by the same question) and the answer. It is deleted when the join lands,
 *          when the wallet refuses (no signature came back), when the retry meets the mismatch (the earlier attempt landed), and
 *          a day after it was saved, by `prunePotRecords` when a pot page opens: past a blockhash's life nothing it guards can
 *          land. The store is the browser's, every read and write inside a try (a private window, blocked site data: the page
 *          then only guards the open page). Pure on an injected store, so a test drives it.
 * Version: 0.2.0 (Sprint 50's fix round: state, time, the program and the opening in the record; pruned; 0.1.0)
 * Sprint:  50 (lane qw)
 */
import { PROGRAM_ID } from "@brot/sdk/read";

/** What the guard needs of a store: the browser's `Storage` has it. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;
type Scannable = KeyValueStore & Pick<Storage, "key" | "length">;

/** "handed": given to the wallet, its end unknown; "expired": the watch ended without seeing it land (it may still have). */
export type JoinState = "handed" | "expired";

type JoinRecord = { v: 1; total: string; state: JoinState; savedAt: number };

/** How long a record is kept: long past any blockhash's life of about a minute, as the campaigns' guards (a day). */
export const KEEP_JOIN_MS = 24 * 60 * 60 * 1_000;
export const JOIN_PREFIX = "brot:pot-join:";

/** The browser's `localStorage`, or `null` where it cannot be reached. */
export function browserStore(): Scannable | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

/** Who and what a record is for: the wallet's join to `answer` of this opening of `pot`. */
export type JoinKey = { wallet: string; pot: string; opening: string; answer: number };

export const joinKey = (k: JoinKey) => `${JOIN_PREFIX}${PROGRAM_ID}:${k.wallet}:${k.pot}:${k.opening}:${k.answer}`;

const parse = (text: string | null | undefined): JoinRecord | null => {
  try {
    const r = text ? (JSON.parse(text) as JoinRecord) : null;
    const fine =
      r !== null &&
      r.v === 1 &&
      /^\d{1,20}$/.test(r.total) &&
      (r.state === "handed" || r.state === "expired") &&
      Number.isFinite(r.savedAt);
    return fine ? r : null;
  } catch {
    return null;
  }
};

/** The entry total saved for this wallet's join, or `undefined`. */
export function savedTotal(store: KeyValueStore | null, key: JoinKey): bigint | undefined {
  try {
    const record = parse(store?.getItem(joinKey(key)));
    return record ? BigInt(record.total) : undefined;
  } catch {
    return undefined;
  }
}

/** Saves the total a join is about to be signed against (state `handed`, or `expired` once its watch ended unseen). */
export function saveTotal(
  store: KeyValueStore | null,
  key: JoinKey,
  total: bigint,
  state: JoinState = "handed",
  now = Date.now(),
) {
  try {
    const record: JoinRecord = { v: 1, total: total.toString(), state, savedAt: now };
    store?.setItem(joinKey(key), JSON.stringify(record));
  } catch {
    // no guard across a reload without a store
  }
}

/** Drops the record: the join landed, the wallet refused, or the retry found the entry moved. */
export function clearTotal(store: KeyValueStore | null, key: JoinKey) {
  try {
    store?.removeItem(joinKey(key));
  } catch {
    // nothing to drop
  }
}

/**
 * Deletes this browser's join records older than a day, and any that does not read as one (privacy: the wallet and the pot
 * stay only while they can matter).
 */
export function prunePotRecords(local: Scannable | null, now: number): void {
  try {
    if (!local) return;
    const stale: string[] = [];
    for (let i = 0; i < local.length; i++) {
      const key = local.key(i);
      if (!key?.startsWith(JOIN_PREFIX)) continue;
      const record = parse(local.getItem(key));
      if (!record || now - record.savedAt > KEEP_JOIN_MS) stale.push(key);
    }
    stale.forEach((key) => local.removeItem(key));
  } catch {
    // A store that refuses to be read holds nothing to prune.
  }
}
