/**
 * Purpose: the voucher statement (V5-PROGRAM-SPEC 1.0 §5.8, §9.3; Sprint 32; Sprint 31's pipeline, program `vouchers`,
 *          whose `voucher_load`s the voucher authority signs in the panel, Sprint 33): what each baker's vouchers are
 *          worth so far, in lamports: every placement a closed week made of its redemptions (crumbs/week.ts), as that
 *          week priced it; and every voucher principal a refund sent to the fee vault (`EntrySettled.voucherToFee`),
 *          re-issued when the vouchers that funded the refunded joins were still valid when the refund was settled
 *          ([G0] "the weekly batch re-issues the voucher if it is still within its validity"; read at the refund's block
 *          time, so a later week never takes back what was re-issued [PROP]). The refunded joins are the settlement's
 *          own: in a Split only the late voucher joins come back, in a one-sided pot or a refund every voucher join does
 *          (the review: a late, expired voucher is never re-issued at the share of an on-time valid one); when several
 *          vouchers funded them, the refund is re-issued in proportion to the valid ones' lamports, rounded down [PROP].
 *          A refund whose vouchers the indexer does not show, or with no block time, is held. The public report shows
 *          the voucher batches in totals only (payouts/report.ts): a baker's line would tell its Crumbs. Reads only.
 *          A USDC campaign's refunded principal is held, never re-issued as lamports (RT-1, statements/usdc-held.ts).
 * Version: 0.1.1 (USDC held; 0.1.0, the review: placements by unit; the refunded joins' own vouchers)
 * Sprint:  32 (BD commissions, Levain goals and Crumbs)
 */
import type { EarnedFile } from "../payouts/earned";
import type { Store } from "../store";
import { earnedFileOf, Sums } from "../statements/earned-file";
import type { AsOf, IndexerFile } from "../statements/facts";
import { lamportsOnly } from "../statements/usdc-held";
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
  placements: number;
  reissues: ReissueLine[];
  held: { what: string; reason: string }[];
};

type Settled = {
  campaign: string;
  opening: number;
  recipient: string;
  voucher_to_fee: string;
  mode: string | null;
  block_time: number | null;
};

export function voucherStatement(i: { indexer: IndexerFile; crumbs: Store; asOf: AsOf }): VoucherStatement {
  const sums = new Sums();
  const placed = i.crumbs.db
    .query("SELECT r.wallet, p.lamports FROM placements p JOIN redemptions r ON r.id = p.redemption ORDER BY p.rowid")
    .all() as { wallet: string; lamports: string }[];
  for (const p of placed) sums.add(p.wallet, "redeemed", BigInt(p.lamports));
  const refunds = i.indexer.db
    .query(
      `SELECT campaign, opening, recipient, voucher_to_fee, mode, block_time FROM settlements
       WHERE role = 'baker' AND voucher_to_fee != '0' AND slot <= ? ORDER BY slot, signature, ix_index, inner_index`,
    )
    .all(Number(i.asOf.slot)) as Settled[];
  const voucherJoins = i.indexer.db.prepare(
    "SELECT voucher, late FROM entries WHERE campaign = ? AND opening = ? AND baker = ? AND voucher IS NOT NULL",
  );
  const spentAt = i.indexer.db.prepare(
    "SELECT lamports, expires_at FROM vouchers WHERE voucher = ? AND campaign = ? AND opening = ? AND state = 'spent'",
  );
  const reissues: ReissueLine[] = [];
  const held: { what: string; reason: string }[] = [];
  const currency = lamportsOnly(i.indexer);
  for (const r of refunds) {
    const what = `${r.campaign}:${r.opening}:${r.recipient}`;
    // RT-1: a USDC campaign's refunded principal is units, never re-issued as lamports (statements/usdc-held.ts).
    const notLamports = currency(r.campaign, r.opening);
    if (notLamports !== null) {
      held.push({ what, reason: notLamports });
      continue;
    }
    const joins = voucherJoins.all(r.campaign, r.opening, r.recipient) as { voucher: string; late: number | null }[];
    const refunded = joins.filter((j) => r.mode !== "Split" || j.late === 1);
    const spent = refunded
      .map((j) => spentAt.get(j.voucher, r.campaign, r.opening) as { lamports: string; expires_at: number } | null)
      .filter((v) => v !== null);
    const total = spent.reduce((t, v) => t + BigInt(v.lamports), 0n);
    if (r.block_time === null) held.push({ what, reason: "a refund settled with no block time" });
    else if (spent.length !== refunded.length || total === 0n)
      held.push({ what, reason: "a voucher principal refunded whose vouchers the indexer does not show" });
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
  return { file: earnedFileOf("vouchers", i.asOf, sums, CRUMBS_RULES), placements: placed.length, reissues, held };
}
