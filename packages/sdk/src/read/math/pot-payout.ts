/**
 * Purpose: what one pot entry is paid (QUESTION-FORMATS-SPEC 1.0.4 sections 4.3, 7.2 to 7.5 and 7.7): an entry is one
 *          baker's money on one answer, each paid on its own floor (I25). A winning entry of a `Split` by its weighted
 *          early money, `floor(weighted × distributable ÷ V_w)`; a `NobodyRight` entry pro rata by money,
 *          `floor(early × back ÷ L)`; `OneSided` and `Refund` as today; its late part whole in every mode, the voucher
 *          principal split by today's `apportion` (./voucher-split.ts, I20; a `NobodyRight` return shared with the fee
 *          vault as `OneSided`'s is, lane qp's [PROP]); the Turbo's snapshot and each entry's Turbo by the same
 *          weights (section 7.5). Mirrors programs/brot-markets/src/math/pot_payout.rs; pinned by
 *          tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK, second pass)
 */
import { PotSettleMode, SettleMode } from "../../idl/generated/types";
import { refuse } from "../errors";
import { argU16, argU64, toU64 } from "./integers";
import { oneSidedRefund } from "./payout";
import { nests, potSub, type PotSums } from "./pot-sums";
import { mulDivFloor } from "./rounding";
import { turboSnapshot, type TurboSnapshot } from "./turbo";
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

/** `floor(weighted × distributable ÷ V_w)` in u128: one winning entry's share of a `Split` (`weighted_share`). */
export function weightedShare(weighted: bigint, distributable: bigint, weightedRight: bigint): bigint {
  [weighted, distributable, weightedRight].forEach((x) => argU64(x, "amount"));
  if (weighted > weightedRight) return refuse("MathOverflow");
  return mulDivFloor(weighted, distributable, weightedRight);
}

/** What one entry is paid under `rule` (`pot_entry_payout`). `MathOverflow` for fields that do not nest. */
export function potEntryPayout(rule: PotEntryRule, entry: PotEntryAmounts, isFirst: boolean): PotEntryPayout {
  [entry.amount, entry.late, entry.voucher, entry.lateVoucher, entry.weighted].forEach((x) => argU64(x, "amount"));
  const early = potSub(entry.amount, entry.late);
  nests(early, entry.weighted);
  let today: SettleMode;
  let onTime: bigint;
  let late = entry.late;
  let oneSidedFee = 0n;
  switch (rule.mode) {
    case PotSettleMode.Refund:
      [today, onTime, late] = [SettleMode.Refund, entry.amount, 0n];
      break;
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
  const zero = { no: 0n, lateNo: 0n, voucherNo: 0n, lateVoucherNo: 0n };
  const todayEntry = {
    ...zero,
    yes: entry.amount,
    lateYes: entry.late,
    voucherYes: entry.voucher,
    lateVoucherYes: entry.lateVoucher,
  };
  const parts = apportion(today, todayEntry, { onTime, late });
  return { amount: parts.baker, oneSidedFee, voucherToFee: parts.toFee };
}

/** The Turbo's snapshot (`pot_turbo_snapshot`): `NobodyRight` as a `Split` with no winning Turbo. */
export function potTurboSnapshot(mode: PotSettleMode, sums: PotSums, turboFeeBps: number): TurboSnapshot {
  const today =
    mode === PotSettleMode.Split || mode === PotSettleMode.NobodyRight
      ? SettleMode.Split
      : mode === PotSettleMode.OneSided
        ? SettleMode.OneSided
        : SettleMode.Refund;
  return turboSnapshot(today, sums.turboRight, sums.turboWrong, argU16(turboFeeBps, "turboFeeBps"));
}

/** One entry's Turbo (`PotEntryTurbo`): its whole Turbo (late part inside), the late part, its weighted early Turbo. */
export type PotEntryTurbo = { turbo: bigint; lateTurbo: bigint; weightedTurbo: bigint };

/** What one entry's Turbo returns (`pot_entry_turbo`); its late Turbo whole in every mode. */
export function potEntryTurbo(
  mode: PotSettleMode,
  won: boolean,
  snap: TurboSnapshot,
  weightedTurboRight: bigint,
  entry: PotEntryTurbo,
): bigint {
  [entry.turbo, entry.lateTurbo, entry.weightedTurbo, weightedTurboRight].forEach((x) => argU64(x, "turbo"));
  const onTime = potSub(entry.turbo, entry.lateTurbo);
  nests(onTime, entry.weightedTurbo);
  if (mode === PotSettleMode.OneSided || mode === PotSettleMode.Refund) return entry.turbo;
  let shared = 0n;
  if (snap.winning > 0n) {
    shared = !won || onTime === 0n ? 0n : weightedShare(entry.weightedTurbo, snap.distributable, weightedTurboRight);
  } else if (snap.losing > 0n && onTime > 0n) {
    if (onTime > snap.losing) return refuse("MathOverflow");
    shared = mulDivFloor(onTime, snap.distributable, snap.losing);
  }
  return toU64(shared + entry.lateTurbo);
}
