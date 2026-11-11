/**
 * Purpose: the Crumbs snapshot for the airdrop list (V5-PROGRAM-SPEC 1.0 §9.3: "the airdrop list snapshot is taken on
 *          2027-03-16: a draft, not a promise"; Sprint 32): every wallet's Crumbs earned from the campaigns finalized
 *          before the cutoff (2027-03-16 00:00 UTC by default, crumbs/rules.ts), what it redeemed by then and its
 *          balance, with the campaigns still pending; sorted by wallet, nothing ranked or promised. Taken only once the
 *          indexer's chain time has reached the cutoff (an earlier cutoff gives a draft of that day). **Private**: the
 *          team's file, written new with mode 0600 by `scripts/crumbs/snapshot.ts`, never served or published (a
 *          balance is its owner's alone, §9.3); what becomes public of it, and when, is the founders' call. Reads only.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { ValuationParams } from "../prices/valuation";
import type { Store } from "../store";
import { NotComplete, type AsOf, type IndexerFile } from "../statements/facts";
import { isoOf } from "../statements/time";
import { accrualOf } from "./accrual";

export type SnapshotLine = { wallet: string; earned: string; redeemed: string; balance: string; pending: number };
export type CrumbsSnapshot = {
  kind: "brot-crumbs-snapshot/1";
  draft: "a draft, not a promise";
  at: string;
  as_of_slot: string;
  wallets: SnapshotLine[];
};

export function crumbsSnapshot(i: {
  indexer: IndexerFile;
  prices: Store;
  params: ValuationParams;
  crumbs: Store;
  asOf: AsOf;
  at: number;
}): CrumbsSnapshot {
  if (i.asOf.chainTime < i.at) throw new NotComplete(`the indexer has not reached ${isoOf(i.at)} yet`);
  const of = new Map<string, { earned: bigint; redeemed: bigint; pending: number }>();
  const at = (w: string) => of.get(w) ?? of.set(w, { earned: 0n, redeemed: 0n, pending: 0 }).get(w)!;
  for (const r of accrualOf(i.indexer, i.prices, i.params)) {
    if (r.finalizedAt === null || r.finalizedAt >= i.at) continue;
    if (r.held !== null) at(r.baker).pending += 1;
    else at(r.baker).earned += r.crumbs;
  }
  const redeemed = i.crumbs.db
    .query("SELECT wallet, sum(crumbs) AS n FROM redemptions WHERE requested_at < ? GROUP BY wallet")
    .all(i.at) as { wallet: string; n: number }[];
  for (const r of redeemed) at(r.wallet).redeemed += BigInt(r.n);
  const wallets = [...of]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([wallet, s]) => ({
      ...{ wallet, earned: s.earned.toString(), redeemed: s.redeemed.toString() },
      ...{ balance: (s.earned > s.redeemed ? s.earned - s.redeemed : 0n).toString(), pending: s.pending },
    }));
  return {
    ...{ kind: "brot-crumbs-snapshot/1", draft: "a draft, not a promise", at: isoOf(i.at) },
    ...{ as_of_slot: i.asOf.slot.toString(), wallets },
  };
}
