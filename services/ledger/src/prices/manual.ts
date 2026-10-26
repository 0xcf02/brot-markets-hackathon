/**
 * Purpose: a person's SOL/USD price for a gap of the price ledger (V5-PROGRAM-SPEC 1.0 §9.2; Sprint 31): from a named
 *          source with a note, never a guess the code makes, and every valuation that uses it says so (`rule: manual`).
 *          Since the fix round it is bounded: the exponent is the SOL/USD feed's own, −8; the value is within
 *          `MANUAL_MAX_DEVIATION_BPS` (15%) of the nearest recorded price on each side within `MANUAL_NEAR_SECONDS`
 *          (6 h), and at least one recorded price must be that near, so a typo cannot price a gap at ten times the
 *          market; its publish time is not in the future; and who added it is an operator id (`role:<cto|ops|admin|team>`
 *          or `key:<4 to 12 base58 characters>`, a key's short fingerprint), never a person's name. Refused over a
 *          recorded or already added price at the same publish time.
 * Version: 0.1.0 (the fix round; moved from recorder.ts)
 * Sprint:  31 (the price ledger)
 *
 * The 15% and the 6 h are the builder's [AC], to confirm; a gap longer than 6 h on both sides is Hermes's (backfill.ts).
 */
import type { Store } from "../store";

/** The SOL/USD feed's exponent: a manual price carries no other. */
export const MANUAL_EXPONENT = -8;
/** A manual price within this much of the nearest recorded one on each side [AC]. */
export const MANUAL_MAX_DEVIATION_BPS = 1_500n;
/** How far a recorded price may be from a manual one and still bound it, in seconds [AC]. */
export const MANUAL_NEAR_SECONDS = 21_600;
/** Who added a price: a role or a key's short fingerprint, never a name. */
export const OPERATOR_ID = /^(role:(cto|ops|admin|team)|key:[1-9A-HJ-NP-Za-km-z]{4,12})$/;

export type ManualPrice = {
  publishTime: number;
  price: bigint;
  exponent: number;
  source: string;
  note: string;
  addedBy: string;
  addedAt: number;
};

type Near = { publish_time: number; price: string; exponent: number };

/** The nearest recorded prices before and after `t` within the bound's reach. */
function neighbours(ledger: Store, t: number): Near[] {
  const q = (sql: string) => ledger.db.query(sql).get(t, t, MANUAL_NEAR_SECONDS) as Near | null;
  return [
    q("SELECT * FROM sol_usd WHERE publish_time < ? AND ? - publish_time <= ? ORDER BY publish_time DESC LIMIT 1"),
    q("SELECT * FROM sol_usd WHERE publish_time > ? AND publish_time - ? <= ? ORDER BY publish_time LIMIT 1"),
  ].filter((r): r is Near => r !== null);
}

/** Adds a person's price for a gap, after every check; throws a RangeError naming the one that failed. */
export function addManualPrice(ledger: Store, p: ManualPrice): void {
  if (p.price <= 0n) throw new RangeError("a price must be positive");
  if (p.exponent !== MANUAL_EXPONENT) throw new RangeError(`a manual price's exponent is ${MANUAL_EXPONENT}`);
  if (!p.source.trim() || !p.note.trim()) throw new RangeError("a manual price needs its source and a note");
  if (!OPERATOR_ID.test(p.addedBy))
    throw new RangeError("who added it is an operator id: role:<cto|ops|admin|team> or key:<short fingerprint>");
  if (!Number.isInteger(p.publishTime) || p.publishTime > p.addedAt)
    throw new RangeError("a manual price's publish time is in the past");
  if (ledger.db.query("SELECT 1 FROM sol_usd WHERE publish_time = ?").get(p.publishTime))
    throw new RangeError("the recorder holds a price at that publish time");
  if (ledger.db.query("SELECT 1 FROM manual_prices WHERE publish_time = ?").get(p.publishTime))
    throw new RangeError("a manual price at that publish time is already added");
  const near = neighbours(ledger, p.publishTime);
  if (near.length === 0)
    throw new RangeError(`no recorded price within ${MANUAL_NEAR_SECONDS / 3_600} h to bound it: backfill from Hermes`);
  for (const n of near) {
    if (n.exponent !== MANUAL_EXPONENT) throw new RangeError("a recorded price nearby has another exponent");
    const reference = BigInt(n.price);
    const gap = p.price > reference ? p.price - reference : reference - p.price;
    if (gap * 10_000n > reference * MANUAL_MAX_DEVIATION_BPS)
      throw new RangeError(`more than 15% from the recorded price at ${n.publish_time}: check the value`);
  }
  ledger.db.run(
    `INSERT INTO manual_prices (publish_time, price, exponent, source, note, added_by, added_at) VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [p.publishTime, p.price.toString(), p.exponent, p.source, p.note, p.addedBy, p.addedAt],
  );
}
