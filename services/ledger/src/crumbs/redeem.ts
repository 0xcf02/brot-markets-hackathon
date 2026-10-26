/**
 * Purpose: a redemption of Crumbs, as its owner signed it (V5-PROGRAM-SPEC 1.0 §9.3; flows §3.10, "redeems 1,000
 *          Crumbs"; Sprint 32): written to the Crumbs ledger with the exact text, its signature and its nonce (each used
 *          once), queued for the weekly batches, when the wallet's balance holds it beside its earlier redemptions,
 *          checked inside the write's own transaction so two redemptions at once never spend the same Crumbs (the
 *          balance's earned part only grows: it comes from finalized campaigns, each join's value frozen at its first
 *          use). A redemption is never undone or changed; the weeks place it by 1,000-Crumb units (crumbs/week.ts). The
 *          caller has verified the challenge (crumbs/challenges.ts); this writes nothing else and logs nothing.
 * Version: 0.1.0 (the review: an answered challenge carries its text; placements by unit)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { Store } from "../store";
import { redeemedOf } from "./accrual";
import type { Answered } from "./challenges";

/** A redemption the balance does not hold. */
export class NotEnoughCrumbs extends Error {
  override name = "NotEnoughCrumbs";
}

/** Queues `c`'s redemption when `earned` covers it beside the wallet's earlier ones; returns its id. */
export function recordRedemption(crumbs: Store, c: Answered, signature: string, earned: bigint, now: number): number {
  if (c.purpose !== "redeem" || c.crumbs === null) throw new RangeError("not a redemption's challenge");
  return crumbs.tx(() => {
    if (redeemedOf(crumbs, c.wallet) + BigInt(c.crumbs!) > earned) throw new NotEnoughCrumbs("not enough Crumbs");
    const result = crumbs.db.run(
      `INSERT INTO redemptions (wallet, crumbs, message, signature, nonce, requested_at) VALUES (?, ?, ?, ?, ?, ?)`,
      [c.wallet, c.crumbs!, c.message, signature, c.nonce, now],
    );
    return Number(result.lastInsertRowid);
  });
}
