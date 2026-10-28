/**
 * Purpose: what each payout of the reference model pays once the snapshot is taken (TP sections 3.4.7, 3.4.16):
 *          an entry (its early share by mode, plus its late refund), the fee Brot collects, the prize back to the
 *          opener and the creator's share, a house campaign's going to Brot with the fee (I12′, Sprint 25); and I9 as a
 *          property of the payout rule. Split out of invariant-model.ts and invariant-checks.ts.
 * Version: 0.1.2 (Sprint 27: a voucher's principal to the fee vault, `entryParts`; 0.1.1, Sprint 25: the house share;
 *          0.1.0, Sprint 14: the no-entry refund keeps the 10%)
 * Sprint:  04 (contract freeze, lane E); 14 (lane INV14: the no-entry refund keeps the 10%, founder answer 8); 25; 27;
 *          28 (the Turbo fee in `collectDue`)
 */
import {
  HOUSE_REASONS,
  isLate,
  ONE_SIDED_BPS,
  sideTotal,
  sumOf,
  winningSide,
  type Join,
  type ModelCampaign,
} from "./invariant-model";
import { turboFeeOf } from "./invariant-turbo";
import { oneSidedFee, payoutOf } from "./money-model";

/** The voucher-funded part of some joins (Sprint 27). */
export const voucherIn = (joins: Join[]) => sumOf(joins.filter((j) => j.voucher));

/**
 * What `settle_entry` sends for one baker's entry: its early share (per mode) plus its late refund, split between the
 * baker and the fee vault so no refunded voucher principal reaches the baker (Sprint 27, I20; voucher_split.rs): a
 * Refund's voucher part whole and every late voucher join to the fee vault; in OneSided the baker gets
 * `floor(net × own ÷ early)` of its net refund, `own` the early part it paid itself; a Split win is the baker's.
 */
export function entryParts(c: ModelCampaign, baker: string): { baker: bigint; toFee: bigint } {
  const s = c.snapshot;
  if (!s) throw new Error("entryParts before the snapshot");
  const mine = c.joins.filter((j) => j.baker === baker);
  const late = mine.filter((j) => isLate(c, j.at));
  const early = mine.filter((j) => !isLate(c, j.at));
  if (s.mode === "Refund") return { baker: sumOf(mine) - voucherIn(mine), toFee: voucherIn(mine) };
  const lateBack = { baker: sumOf(late) - voucherIn(late), toFee: voucherIn(late) };
  if (s.mode === "OneSided") {
    const amount = sumOf(early);
    const net = amount - oneSidedFee(amount, ONE_SIDED_BPS, baker === s.firstBaker);
    const own = amount === 0n ? 0n : (net * (amount - voucherIn(early))) / amount;
    return { baker: own + lateBack.baker, toFee: net - own + lateBack.toFee };
  }
  const won = sideTotal(early, winningSide(c));
  return { baker: payoutOf(won, s.distributable, s.winning) + lateBack.baker, toFee: lateBack.toFee };
}

/** What `settle_entry` pays the baker itself. */
export const entryPayout = (c: ModelCampaign, baker: string) => entryParts(c, baker).baker;

/** A refund returns the 10% only for a house failure with someone in the pot (P-4; founder answer 8). */
const refundsFee = (c: ModelCampaign) => HOUSE_REASONS.has(c.voidReason) && c.joins.length > 0;

/** What `collect_fee` moves to the fee vault: a house campaign's share with the fee (Sprint 25), the Turbo fee (28). */
export function collectDue(c: ModelCampaign): bigint {
  const s = c.snapshot;
  if (!s) return 0n;
  if (s.mode === "Split") return s.fee - s.fromFee + c.openingFee + houseShareOf(c) + turboFeeOf(c);
  if (s.mode === "OneSided") return s.oneSidedFees + c.openingFee;
  return refundsFee(c) ? 0n : c.openingFee;
}

/** What `settle_prize` pays the opener (Split: none, the prize is in the distributable). */
export function prizeDue(c: ModelCampaign): bigint {
  const s = c.snapshot;
  if (!s || s.mode === "Split") return 0n;
  if (s.mode === "OneSided") return c.prize;
  return c.prize + (refundsFee(c) ? c.openingFee : 0n);
}

/** The share the snapshot computed (P-1: none on a void or a one-sided pot), whoever it goes to. */
export const shareOf = (c: ModelCampaign) =>
  c.snapshot?.mode === "Split" ? c.snapshot.fromPot + c.snapshot.fromFee : 0n;

/** The creator's share, `settle_creator_share`'s: none for a house campaign, whose share is Brot's (I12′). */
export const shareDue = (c: ModelCampaign) => (c.origin === "House" ? 0n : shareOf(c));

/** A house campaign's share, which `collect_fee` moves to the fee vault with the fee (I12′). */
export const houseShareOf = (c: ModelCampaign) => (c.origin === "House" ? shareOf(c) : 0n);

export const winnersOf = (c: ModelCampaign) => c.snapshot?.winners ?? 0;

/**
 * I9, as a property of the payout rule: an entry split across two wallets never receives more than the
 * whole entry does (the floor of the sum is at least the sum of the floors).
 */
export function checkSplitNeverPaysMore(amount: bigint, distributable: bigint, winning: bigint) {
  const half = amount / 2n;
  const split = payoutOf(half, distributable, winning) + payoutOf(amount - half, distributable, winning);
  const whole = payoutOf(amount, distributable, winning);
  if (split > whole) throw new Error(`I9: an entry of ${amount} split in two gets ${split}, whole ${whole}`);
}
