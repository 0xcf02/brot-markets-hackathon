/**
 * Purpose: the settlement's oracle in the LiteSVM tests (QUESTION-FORMATS-SPEC 1.0.5 sections 7.2 to 7.5, I25), written
 *          apart from `settle_books.rs`: what Brot keeps of a settled pot by its stored mode and void class, what the
 *          opening prize's settlement returns, what the books say has left the vault, and I25 after any instruction of the
 *          settlement (the vault holds exactly `booked_in - booked_out`).
 * Version: 0.1.0
 * Sprint:  50 (the pot's tally, snapshot, payments and close)
 */
import { held } from "./questions-pot-flow";
import { readPot, type PotAt } from "./questions-pot-kit";
import type { World } from "./setup";

/** A void's reasons that are the house's failure (`MissedWindow`, `StaleFeed`, `TeamHouseFailure`, `ExponentChanged`). */
const HOUSE_FAILURE = new Set([1, 3, 4, 9]);

/** What Brot keeps of a settled pot, by the stored mode (the kit's own oracle, written apart from `settle_books.rs`). */
export function keptOf(p: Record<string, any>): bigint {
  const opening = p.opening_fee as bigint;
  if (p.settle_mode === 0 || p.settle_mode === 2) {
    const share = p.origin === 2 ? (p.snapshot.share as bigint) : 0n;
    return (
      (p.snapshot.fee as bigint) - (p.share_from_fee as bigint) + opening + share + (p.snapshot.turbo_fee as bigint)
    );
  }
  if (p.settle_mode === 1) return (p.one_sided_fees as bigint) + opening;
  return HOUSE_FAILURE.has(p.void_reason) ? 0n : opening;
}

/** What the opening prize's settlement returns: the prize, and the opening fee after a house failure. */
export function openingBack(p: Record<string, any>): bigint {
  if (p.settle_mode === 0) return 0n;
  const house = p.settle_mode === 3 && HOUSE_FAILURE.has(p.void_reason);
  return (p.prize_lamports as bigint) + (house ? (p.opening_fee as bigint) : 0n);
}

/** What the books say has left the vault: the entries, the share, the voucher principal, the Turbo, the fee, the prizes. */
export function booksOut(p: Record<string, any>): bigint {
  const parts = [
    p.snapshot.paid_out,
    p.voucher_to_fee,
    p.snapshot.turbo_paid_out,
    p.fee_collected ? keptOf(p) : 0n,
    p.prize_settled ? openingBack(p) : 0n,
    p.sponsor_prize_returned,
    p.sponsor_brot_returned,
  ] as bigint[];
  return parts.reduce((sum, part) => sum + part, 0n);
}

/** I25 after any instruction of the settlement: the vault holds exactly `booked_in − booked_out`. */
export const booksEqualVaultAfter = (w: World, at: PotAt) => {
  const p = readPot(w, at.pot);
  return held(w, at) === (p.snapshot.booked_in as bigint) - booksOut(p);
};
