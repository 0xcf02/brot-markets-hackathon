/**
 * Purpose: what one pot entry is paid (QUESTION-FORMATS-SPEC 1.0.4 sections 4.3, 7.2 to 7.5 and 7.7): an entry is one
 *          baker's money on one answer, each paid on its own floor (I25). A winning entry of a `Split` by its weighted
 *          early money, `floor(weighted × distributable ÷ V_w)`; a `NobodyRight` entry pro rata by money,
 *          `floor(early × back ÷ L)`; `OneSided` as today; a `Refund` whole before any weight is read (`refunded`, so
 *          an entry `pot_tally` never read is refunded as one it did); its late part whole in every mode, the voucher
 *          principal split by today's `apportion` (./voucher-split.ts, I20; a `NobodyRight` return shared with the fee
 *          vault as `OneSided`'s is, lane qp's [PROP]). The Turbo's twin is ./pot-turbo.ts. Mirrors
 *          programs/brot-markets/src/math/pot_payout.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.2.0 (lane qp's fix round: a `Refund` reads no weight, `refunded`; the Turbo moved to ./pot-turbo.ts; 0.1.0)
 * Sprint:  48 (lane qw: the pot's math in the SDK, second and third passes)
 */
import { PotSettleMode, SettleMode } from "../../idl/generated/types";
import { refuse } from "../errors";
import { argU64 } from "./integers";
import { oneSidedRefund } from "./payout";
import { nests, potSub } from "./pot-sums";
import { mulDivFloor } from "./rounding";
import { apportion } from "./voucher-split";

/** The part of a pot's snapshot an entry is paid from (`PotRule`; renamed here, as ./settle.ts holds today's). */
export type PotEntryRule = {
  mode: PotSettleMode;
  weightedRight: bigint;
  /** L: every early entry on `NobodyRight`. */
  wrong: bigint;
  distributable: bigint;
  oneSidedFeeBps: number;
};

/** One `PotEntry` (`PotEntryAmounts`): money and voucher principal with their late parts inside, weighted, won. */
export type PotEntryAmounts = {
  amount: bigint;
  late: bigint;
  voucher: bigint;
  lateVoucher: bigint;
  weighted: bigint;
  won: boolean;
};

/** What one entry pays its baker, the one-sided fee Brot keeps, and the voucher principal to the fee vault. */
export type PotEntryPayout = { amount: bigint; oneSidedFee: bigint; voucherToFee: bigint };

const ZERO_SIDE = { no: 0n, lateNo: 0n, voucherNo: 0n, lateVoucherNo: 0n };

/** `floor(weighted × distributable ÷ V_w)` in u128: one winning entry's share of a `Split` (`weighted_share`). */
export function weightedShare(weighted: bigint, distributable: bigint, weightedRight: bigint): bigint {
  [weighted, distributable, weightedRight].forEach((x) => argU64(x, "amount"));
  if (weighted > weightedRight) return refuse("MathOverflow");
  return mulDivFloor(weighted, distributable, weightedRight);
}

/** One entry back whole, its voucher principal to the fee vault; it reads the money and the voucher only (`refunded`). */
function refunded(entry: PotEntryAmounts): PotEntryPayout {
  const todayEntry = { ...ZERO_SIDE, yes: entry.amount, lateYes: 0n, voucherYes: entry.voucher, lateVoucherYes: 0n };
  const parts = apportion(SettleMode.Refund, todayEntry, { onTime: entry.amount, late: 0n });
  return { amount: parts.baker, oneSidedFee: 0n, voucherToFee: parts.toFee };
}

/** What one entry is paid under `rule` (`pot_entry_payout`). `MathOverflow` for fields that do not nest. */
export function potEntryPayout(rule: PotEntryRule, entry: PotEntryAmounts, isFirst: boolean): PotEntryPayout {
  [entry.amount, entry.late, entry.voucher, entry.lateVoucher, entry.weighted].forEach((x) => argU64(x, "amount"));
  if (rule.mode === PotSettleMode.Refund) return refunded(entry);
  const early = potSub(entry.amount, entry.late);
  nests(early, entry.weighted);
  let today: SettleMode;
  let onTime: bigint;
  let oneSidedFee = 0n;
  switch (rule.mode) {
    case PotSettleMode.OneSided: {
      const refund = oneSidedRefund(early, rule.oneSidedFeeBps, isFirst);
      [today, onTime, oneSidedFee] = [SettleMode.OneSided, refund.payout, refund.fee];
      break;
    }
    case PotSettleMode.NobodyRight:
      if (early > rule.wrong) return refuse("MathOverflow");
      today = SettleMode.OneSided;
      onTime = early === 0n ? 0n : mulDivFloor(early, rule.distributable, rule.wrong);
      break;
    case PotSettleMode.Split:
      today = SettleMode.Split;
      onTime = entry.won && early > 0n ? weightedShare(entry.weighted, rule.distributable, rule.weightedRight) : 0n;
      break;
    default:
      throw new RangeError(`a pot settle mode is 0 to 3, not ${String(rule.mode)}`);
  }
  const todayEntry = {
    ...ZERO_SIDE,
    yes: entry.amount,
    lateYes: entry.late,
    voucherYes: entry.voucher,
    lateVoucherYes: entry.lateVoucher,
  };
  const parts = apportion(today, todayEntry, { onTime, late: entry.late });
  return { amount: parts.baker, oneSidedFee, voucherToFee: parts.toFee };
}
