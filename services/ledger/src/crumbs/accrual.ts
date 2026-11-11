/**
 * Purpose: a wallet's Crumbs, computed from the chain each time and never stored (V5-PROGRAM-SPEC 1.0 §5.8, §9.3;
 *          Sprint 32): its Crumbs inputs (the indexer's on-time losing `usd_micros` per campaign, seeder and
 *          voucher-funded joins and refunds left out, decision B kept: the rule reads each join's flag), their
 *          PRICE_MISSING joins valued by the price ledger (prices/crumbs-fill.ts); each campaign's Crumbs are its value
 *          in whole US dollars, rounded down (crumbs/rules.ts); a row the indexer or the price ledger holds counts
 *          nothing yet and is listed as pending. The balance is what was earned less every redemption the wallet
 *          signed (crumbs.sqlite). Each row carries its finalization's block time, for the snapshot. **A balance is
 *          its owner's alone** (§9.3): only the signed read (crumbs/routes.ts) and the team's private export of
 *          2027-03-16 (crumbs/snapshot.ts) call this, and nothing here logs. Reads only.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import { fillCrumbsInputs } from "../prices/crumbs-fill";
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import type { IndexerFile } from "../statements/facts";
import { USD_MICROS_PER_CRUMB } from "./rules";

export type AccrualRow = {
  campaign: string;
  opening: number;
  baker: string;
  crumbs: bigint;
  usdMicros: bigint | null;
  finalizedAt: number | null;
  held: string | null;
};
export type Balance = { earned: bigint; redeemed: bigint; balance: bigint; pending: number };

/** The Crumbs rows of every wallet, or of `wallet` only. */
export function accrualOf(indexer: IndexerFile, prices: Store, params: ValuationParams, wallet?: string): AccrualRow[] {
  const finalized = indexer.db.prepare(
    "SELECT min(block_time) AS t FROM events WHERE campaign = ? AND opening = ? AND name = 'CampaignFinalized'",
  );
  return fillCrumbsInputs(indexer, prices, params, wallet).map((r) => ({
    ...{ campaign: r.campaign, opening: r.opening, baker: r.baker, usdMicros: r.usdMicros, held: r.held },
    crumbs: r.usdMicros === null ? 0n : r.usdMicros / USD_MICROS_PER_CRUMB,
    finalizedAt: (finalized.get(r.campaign, r.opening) as { t: number | null }).t,
  }));
}

/** The Crumbs `wallet` redeemed so far, every redemption it signed counted (queued or placed in a week). */
export const redeemedOf = (crumbs: Store, wallet: string): bigint =>
  BigInt(
    (
      crumbs.db.query("SELECT coalesce(sum(crumbs), 0) AS n FROM redemptions WHERE wallet = ?").get(wallet) as {
        n: number;
      }
    ).n,
  );

/** A wallet's balance from its rows and its redemptions; never below zero. */
export function balanceOf(rows: readonly AccrualRow[], redeemed: bigint): Balance {
  const earned = rows.reduce((t, r) => t + r.crumbs, 0n);
  const balance = earned > redeemed ? earned - redeemed : 0n;
  return { earned, redeemed, balance, pending: rows.filter((r) => r.held !== null).length };
}

/** `wallet`'s balance now. */
export const walletBalance = (
  indexer: IndexerFile,
  prices: Store,
  params: ValuationParams,
  crumbs: Store,
  wallet: string,
): Balance => balanceOf(accrualOf(indexer, prices, params, wallet), redeemedOf(crumbs, wallet));
