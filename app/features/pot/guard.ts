/**
 * Purpose: the pot join's retry guard that survives a reload (A-9; Sprint 50): the entry total a join was signed against, kept
 *          per wallet, pot and answer before the wallet sees the transaction, so a join whose answer never came, sent again
 *          after the page was closed and opened, cannot add a second entry: the retry passes the saved total, and a join that
 *          did land makes `preparePotJoin` refuse it (`EntryTotalMismatch`). The record goes when a join lands, and when the
 *          retry meets that mismatch (the earlier attempt landed). The store is the browser's, every read and write inside a
 *          try (a private window, blocked site data: the page then only guards the open page, as before). Pure on an injected
 *          store, so a test drives it.
 * Version: 0.1.0
 * Sprint:  50 (lane qw)
 */

/** What the guard needs of a store: the browser's `Storage` has it. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The browser's `localStorage`, or `null` where it cannot be reached. */
export function browserStore(): KeyValueStore | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

const keyOf = (wallet: string, pot: string, answer: number) => `brot:pot-join:${wallet}:${pot}:${answer}`;

/** The entry total saved for this wallet's join to `answer` of `pot`, or `undefined`. */
export function savedTotal(
  store: KeyValueStore | null,
  wallet: string,
  pot: string,
  answer: number,
): bigint | undefined {
  try {
    const text = store?.getItem(keyOf(wallet, pot, answer));
    return text && /^\d{1,20}$/.test(text) ? BigInt(text) : undefined;
  } catch {
    return undefined;
  }
}

/** Saves the total a join is about to be signed against; a store that fails leaves the page's own guard. */
export function saveTotal(store: KeyValueStore | null, wallet: string, pot: string, answer: number, total: bigint) {
  try {
    store?.setItem(keyOf(wallet, pot, answer), total.toString());
  } catch {
    // no guard across a reload without a store
  }
}

/** Drops the record: the join landed, or the retry found the entry moved. */
export function clearTotal(store: KeyValueStore | null, wallet: string, pot: string, answer: number) {
  try {
    store?.removeItem(keyOf(wallet, pot, answer));
  } catch {
    // nothing to drop
  }
}
