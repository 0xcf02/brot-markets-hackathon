/**
 * Purpose: Brot's fee and the creator share on a pot with N answers (QUESTION-FORMATS-SPEC 1.0.4 sections 7.2 and 7.4;
 *          Q-1 (b) [FD 2026-11-16], R-3 option 1 restored [FD 2026-11-17]): the fee capped at `fee_cap_bps` of the
 *          entries when someone is right, uncapped when nobody is; the share when nobody is right; the viability rule on
 *          the capped fee. Mirrors programs/brot-markets/src/math/pot_fee.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK, second pass)
 *
 * ```text
 * someone right   fee = min(ceil(L × fee_bps ÷ 10,000), floor((V + L) × fee_cap_bps ÷ 10,000))
 * nobody right    fee = ceil(L × fee_bps ÷ 10,000)                       V = 0, so L is every early entry
 * the share       C = floor((V + L) × creator_share_bps ÷ 10,000); from_pot = min(C, L − fee); from_fee = min(C − from_pot, fee)
 * viable          L > fee + floor((V + L) × creator_share_bps ÷ 10,000)
 * ```
 */
import { refuse } from "../errors";
import { houseFee } from "./fees";
import { argU16, argU64, minBig, toU64 } from "./integers";
import type { CreatorShare } from "./payout";
import { bpsFloorWide, checkedBps } from "./rounding";

/** `right + wrong` as a u128 (`base`). */
const base = (right: bigint, wrong: bigint): bigint => argU64(right, "right") + argU64(wrong, "wrong");

/** Brot's fee (`pot_fee`); `nobodyRight` with early money on a winning answer is `MathOverflow`. */
export function potFee(right: bigint, wrong: bigint, feeBps: number, feeCapBps: number, nobodyRight: boolean): bigint {
  checkedBps(argU16(feeCapBps, "feeCapBps"));
  const fee = houseFee(wrong, feeBps);
  if (nobodyRight) return argU64(right, "right") !== 0n ? refuse("MathOverflow") : fee;
  return minBig(fee, toU64(bpsFloorWide(base(right, wrong), feeCapBps)));
}

/** The creator share of `entries` early money when nobody is right (`nobody_right_share`). */
export function nobodyRightShare(entries: bigint, fee: bigint, creatorShareBps: number): CreatorShare {
  const share = bpsFloorWide(argU64(entries, "entries"), argU16(creatorShareBps, "creatorShareBps"));
  const kept = toU64(entries - argU64(fee, "fee"));
  const fromPot = minBig(share, kept);
  const fromFee = minBig(share - fromPot, fee);
  return { fromPot: toU64(fromPot), fromFee: toU64(fromFee) };
}

/** The viability rule on the capped fee (`pot_viable`). */
export function potViable(right: bigint, wrong: bigint, fee: bigint, creatorShareBps: number): boolean {
  const share = bpsFloorWide(base(right, wrong), argU16(creatorShareBps, "creatorShareBps"));
  return wrong > argU64(fee, "fee") + share;
}
