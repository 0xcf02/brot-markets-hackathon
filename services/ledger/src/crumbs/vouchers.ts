/**
 * Purpose: the voucher statement (V5-PROGRAM-SPEC 1.0 §5.8, §9.3; Sprint 32; Sprint 31's pipeline, program `vouchers`,
 *          whose `voucher_load`s the voucher authority signs in the panel, Sprint 33): what each baker's vouchers are
 *          worth so far, in lamports: every redemption a closed week placed (crumbs/week.ts), as its week priced it; and
 *          every voucher principal a refund sent to the fee vault (`EntrySettled.voucherToFee`: a void, a cancel, a late
 *          join, a one-sided pot), re-issued when the voucher that funded it was still valid when the refund was
 *          settled ([G0] "the weekly batch re-issues the voucher if it is still within its validity"; read at the
 *          refund's block time, so a later week never takes back what was re-issued [PROP]). When several vouchers
 *          funded one entry, the refund is re-issued in proportion to the valid ones' lamports, rounded down [PROP]. A
 *          refund whose vouchers the indexer does not show, or with no block time, is held. The public report shows the
 *          voucher batches in totals only (payouts/report.ts): a baker's line would tell its Crumbs. Reads only.
 * Version: 0.0.1
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { EarnedFile } from "../payouts/earned";
import type { Store } from "../store";
import { earnedFileOf, Sums } from "../statements/earned-file";
import type { AsOf, IndexerFile } from "../statements/facts";
import { CRUMBS_RULES } from "./rules";

export type ReissueLine = {
  campaign: string;
  baker: string;
  refunded: string;
  reissued: string;
  settled_at: number;
};
export type VoucherStatement = {
  file: EarnedFile;
  redemptions: number;
  reissues: ReissueLine[];
  held: { what: string; reason: string }[];
};

type Settled = {
  campaign: string;
  opening: number;
  recipient: string;
  voucher_to_fee: string;
  block_time: number | null;
};
type Spent = { lamports: string; expires_at: number };

export function voucherStatement(i: { indexer: IndexerFile; crumbs: Store; asOf: AsOf }): VoucherStatement {
  const sums = new Sums();
  const placed = i.crumbs.db
    .query("SELECT wallet, lamports FROM redemptions WHERE week IS NOT NULL ORDER BY id")
    .all() as { wallet: string; lamports: string }[];
  for (const r of placed) sums.add(r.wallet, "redeemed", BigInt(r.lamports));
  const refunds = i.indexer.db
    .query(
      `SELECT campaign, opening, recipient, voucher_to_fee, block_time FROM settlements
       WHERE role = 'baker' AND voucher_to_fee != '0' AND slot <= ? ORDER BY slot, signature, ix_index, inner_index`,
    )
    .all(Number(i.asOf.slot)) as Settled[];
  const spentIn = i.indexer.db.prepare(
    "SELECT lamports, expires_at FROM vouchers WHERE campaign = ? AND opening = ? AND baker = ? AND state = 'spent'",
  );
  const reissues: ReissueLine[] = [];
  const held: { what: string; reason: string }[] = [];
  for (const r of refunds) {
    const what = `${r.campaign}:${r.opening}:${r.recipient}`;
    const spent = spentIn.all(r.campaign, r.opening, r.recipient) as Spent[];
    const total = spent.reduce((t, v) => t + BigInt(v.lamports), 0n);
    if (r.block_time === null) held.push({ what, reason: "a refund settled with no block time" });
    else if (total === 0n)
      held.push({ what, reason: "a voucher principal refunded, no voucher of the baker spent there" });
    else {
      const valid = spent.filter((v) => v.expires_at > r.block_time!).reduce((t, v) => t + BigInt(v.lamports), 0n);
      const reissued = (BigInt(r.voucher_to_fee) * valid) / total;
      sums.add(r.recipient, "reissued", reissued);
      reissues.push({
        ...{ campaign: `${r.campaign}:${r.opening}`, baker: r.recipient, refunded: r.voucher_to_fee },
        ...{ reissued: reissued.toString(), settled_at: r.block_time },
      });
    }
  }
  return { file: earnedFileOf("vouchers", i.asOf, sums, CRUMBS_RULES), redemptions: placed.length, reissues, held };
}
