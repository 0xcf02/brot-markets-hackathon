/**
 * Purpose: a pot's Turbo (QUESTION-FORMATS-SPEC 1.0.4 section 7.5): the Turbo's snapshot, today's `turboSnapshot` on
 *          T_W and T_L summed as V and L (`NobodyRight` as a `Split` with no winning Turbo, so the losing Turbo comes
 *          back less Brot's Turbo fee), and what one entry's Turbo returns: whole in `OneSided` and `Refund` (a `Refund`
 *          before any check); in a `Split` with winning Turbo, a winner's `floor(weighted_turbo × T_dist ÷ weighted T_W)`;
 *          with none, each losing entry's on-time Turbo pro rata by money, and a winning entry holding on-time Turbo
 *          does not nest (`MathOverflow`); its late Turbo whole in every mode. Mirrors
 *          programs/brot-markets/src/math/pot_turbo.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.1.0 (lane qp's fix round: moved out of ./pot-payout.ts; a `Refund` reads no weight, RT-1; no winner's
 *          Turbo when none wins, RT-4)
 * Sprint:  48 (lane qw: the pot's math in the SDK, third pass)
 */
import { PotSettleMode, SettleMode } from "../../idl/generated/types";
import { refuse } from "../errors";
import { argU16, argU64, toU64 } from "./integers";
import { weightedShare } from "./pot-payout";
import { nests, potSub, type PotSums } from "./pot-sums";
import { mulDivFloor } from "./rounding";
import { turboSnapshot, type TurboSnapshot } from "./turbo";

/** The Turbo's snapshot (`pot_turbo_snapshot`). */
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

/** What one entry's Turbo returns (`pot_entry_turbo`). */
export function potEntryTurbo(
  mode: PotSettleMode,
  won: boolean,
  snap: TurboSnapshot,
  weightedTurboRight: bigint,
  entry: PotEntryTurbo,
): bigint {
  [entry.turbo, entry.lateTurbo, entry.weightedTurbo, weightedTurboRight].forEach((x) => argU64(x, "turbo"));
  if (mode === PotSettleMode.Refund) return entry.turbo;
  const onTime = potSub(entry.turbo, entry.lateTurbo);
  nests(onTime, entry.weightedTurbo);
  if (mode === PotSettleMode.OneSided) return entry.turbo;
  let shared = 0n;
  if (snap.winning > 0n) {
    shared = !won || onTime === 0n ? 0n : weightedShare(entry.weightedTurbo, snap.distributable, weightedTurboRight);
  } else if (won && onTime > 0n) {
    // Nobody holds winning Turbo, so a winning entry holding some on time does not nest (red team RT-4).
    return refuse("MathOverflow");
  } else if (snap.losing > 0n && onTime > 0n) {
    if (onTime > snap.losing) return refuse("MathOverflow");
    shared = mulDivFloor(onTime, snap.distributable, snap.losing);
  }
  return toU64(shared + entry.lateTurbo);
}
