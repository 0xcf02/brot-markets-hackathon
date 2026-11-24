/**
 * Purpose: where a settled entry's voucher principal goes (V5-PROGRAM-SPEC 1.0.4 sections 5.8 and 8, I20): what comes
 *          back of an entry, split between its baker and the fee vault, so a refund never pays a voucher's principal to
 *          the baker. Mirrors programs/brot-markets/src/instructions/settlement/voucher_split.rs (`apportion`, with
 *          `EntryAmounts::on_time` and `late_voucher`), which the pot's entry payout calls (./pot-payout.ts); pinned by
 *          tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK, second pass)
 *
 * - the late part: its voucher principal to the fee vault, the rest to the baker, in any mode;
 * - a `Refund` returns the entry whole: its voucher principal whole to the fee vault, the rest to the baker;
 * - the on-time part in `OneSided`: the baker gets `floor(back × own ÷ on_time)`, the fee vault the rest;
 * - the on-time part in a `Split`: the baker's.
 */
import { SettleMode } from "../../idl/generated/types";
import { toU64 } from "./integers";
import { mulDivFloor } from "./rounding";

/** One entry on both sides, late and voucher parts inside (`EntryAmounts`). */
export type VoucherEntry = {
  yes: bigint;
  no: bigint;
  lateYes: bigint;
  lateNo: bigint;
  voucherYes: bigint;
  voucherNo: bigint;
  lateVoucherYes: bigint;
  lateVoucherNo: bigint;
};

/** What comes back of one entry before the voucher's part is taken out (`Back`). */
export type Back = { onTime: bigint; late: bigint };

/** The baker's part and the voucher principal for the fee vault (`Parts`). */
export type Parts = { baker: bigint; toFee: bigint };

const sub = (a: bigint, b: bigint) => toU64(a - b);
const sum = (a: bigint, b: bigint) => toU64(a + b);

/** The entry's on-time principal and its voucher-funded part (`EntryAmounts::on_time`). */
export function voucherOnTime(e: VoucherEntry): [bigint, bigint] {
  const total = sum(sub(e.yes, e.lateYes), sub(e.no, e.lateNo));
  const voucherYes = sub(e.voucherYes, e.lateVoucherYes);
  return [total, sum(voucherYes, sub(e.voucherNo, e.lateVoucherNo))];
}

/** The late voucher principal, both sides (`EntryAmounts::late_voucher`). */
export const lateVoucher = (e: VoucherEntry): bigint => sum(e.lateVoucherYes, e.lateVoucherNo);

/** Splits `back` between the baker and the fee vault under `mode` (`apportion`). */
export function apportion(mode: SettleMode, entry: VoucherEntry, back: Back): Parts {
  if (mode === SettleMode.Refund) {
    const voucher = sum(entry.voucherYes, entry.voucherNo);
    const whole = sum(back.onTime, back.late);
    return { baker: sub(whole, voucher), toFee: voucher };
  }
  const late = lateVoucher(entry);
  const bakerLate = sub(back.late, late);
  let bakerOnTime = back.onTime;
  if (mode === SettleMode.OneSided) {
    const [onTime, voucher] = voucherOnTime(entry);
    bakerOnTime = onTime === 0n ? 0n : mulDivFloor(back.onTime, sub(onTime, voucher), onTime);
  }
  const feeOnTime = sub(back.onTime, bakerOnTime);
  return { baker: sum(bakerOnTime, bakerLate), toFee: sum(feeOnTime, late) };
}
