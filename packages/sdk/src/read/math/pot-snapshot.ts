/**
 * Purpose: the snapshot of a pot with N answers (QUESTION-FORMATS-SPEC 1.0.4 sections 7.2 to 7.5): today's pure parts
 *          (`creatorShare`, `distributable`, the OneSided and Refund returns, the Turbo snapshot) with the answers added
 *          up. W is the winning answers (a tie: their union), V their early money and L every other answer's; V_w the
 *          winners' weighted early money; late amounts stay out and come back whole. Brot's fee is capped when someone
 *          is right and uncapped when nobody is (`NobodyRight`). Built from the specification ahead of lane qp's
 *          `math/pot_snapshot.rs`, which it will be pinned to.
 * Version: 0.1.0
 * Sprint:  48 (lane qw: the pot's math in the SDK)
 *
 * ```text
 * fee, someone right  = min(ceil(L × fee_bps ÷ 10,000), floor((V + L) × fee_cap_bps ÷ 10,000))
 * fee, NobodyRight    = ceil(L × fee_bps ÷ 10,000)                      L is every early entry
 * share               = floor((V + L) × creator_share_bps ÷ 10,000); from_pot = min(share, L − fee); the rest from the fee
 * Split               = V > 0, L > fee + share: distributable = V + L − fee − from_pot + the prize + the sponsors' parts
 * OneSided            = V > 0 with L = 0 or L ≤ fee + share (on the capped fee); or one answer alone holds money
 * NobodyRight         = V = 0 with two or more answers holding money: distributable = L − fee − from_pot, back pro rata
 * Refund              = a void (the opening fee by its class), or no entry at all (Brot keeps the opening fee)
 * ```
 * A guess pot (F7) passes its pass's sums (`guess`): V = `stake_within`, V_w = `weighted_within`, its Turbo twins, L the
 * rest; it is never `NobodyRight`, and the one-answer row does not apply (section 7.2's guess row).
 */
import { PotSettleMode, SettleMode } from "../../idl/generated/types";
import { argU16, argU64, minBig, toU64, u128 } from "./integers";
import { creatorShare, distributable } from "./payout";
import { bpsFloorWide, checkedBps } from "./rounding";
import { potFee, potTotals, type GuessSums, type PotBooksInput, type PotTotals } from "./pot-totals";
import { turboSnapshot, type TurboSnapshot } from "./turbo";
import { keptOpeningReturn, voidReturn, type OpenerReturn, type VoidClass } from "./void";

export type PotVerdict = { kind: "Answers"; winners: number } | { kind: "Void"; voidClass: VoidClass };

export type PotSnapshotInput = {
  verdict: PotVerdict;
  answers: number;
  books: PotBooksInput;
  guess?: GuessSums;
  prize: bigint;
  openingFee: bigint;
  /** The sponsors' pot parts: inside the distributable on a Split, back to their payers otherwise. */
  sponsorPrize: bigint;
  feeBps: number;
  feeCapBps: number;
  oneSidedFeeBps: number;
  creatorShareBps: number;
  turboFeeBps: number;
  /** A team pot has no creator share (I12). */
  creatorIsTeam: boolean;
};

export type PotSnapshotOf = PotTotals & {
  mode: PotSettleMode;
  fee: bigint;
  share: bigint;
  shareFromFee: bigint;
  fromPot: bigint;
  distributable: bigint;
  brotKeeps: bigint;
  toOpener: bigint;
  turbo: TurboSnapshot;
};

/** The creator's share on a pot (today's split by source); `NobodyRight` has V = 0, which `creatorShare` refuses. */
function shareOf(input: PotSnapshotInput, v: bigint, l: bigint, fee: bigint) {
  if (input.creatorIsTeam) return { fromPot: 0n, fromFee: 0n };
  if (v > 0n) return creatorShare(v, l, input.prize, fee, input.creatorShareBps);
  const share = bpsFloorWide(l, input.creatorShareBps);
  const fromPot = minBig(share, toU64(l - fee));
  return { fromPot, fromFee: minBig(toU64(share - fromPot), fee) };
}

function settled(mode: PotSettleMode, t: PotTotals, ret: OpenerReturn, turbo: TurboSnapshot): PotSnapshotOf {
  return { ...t, mode, fee: 0n, share: 0n, shareFromFee: 0n, fromPot: 0n, distributable: 0n, ...ret, turbo };
}

/** The snapshot `pot_finalize` stores. `MathOverflow` for a rate above 100% or an amount that does not fit. */
export function potSnapshot(input: PotSnapshotInput): PotSnapshotOf {
  [input.prize, input.openingFee, input.sponsorPrize].forEach((x) => argU64(x, "amount"));
  for (const bps of [input.feeBps, input.feeCapBps, input.oneSidedFeeBps, input.creatorShareBps, input.turboFeeBps])
    checkedBps(argU16(bps, "bps"));
  const winners = input.verdict.kind === "Answers" ? input.verdict.winners : 0;
  const t = potTotals(input.books, winners, input.answers, input.guess);
  const none = (mode: SettleMode) => turboSnapshot(mode, t.turboRight, t.turboWrong, input.turboFeeBps);
  if (input.verdict.kind === "Void") {
    const ret = voidReturn(input.verdict.voidClass, input.prize, input.openingFee);
    return { ...settled(PotSettleMode.Refund, t, ret, none(SettleMode.Refund)), earlyRight: 0n, earlyWrong: 0n };
  }
  const kept = keptOpeningReturn(input.prize, input.openingFee);
  const [v, l] = [t.earlyRight, t.earlyWrong];
  if (v === 0n && l === 0n && t.late === 0n) return settled(PotSettleMode.Refund, t, kept, none(SettleMode.Refund));
  const nobody = v === 0n && !input.guess && t.held >= 2;
  if (!nobody && (v === 0n || l === 0n)) return settled(PotSettleMode.OneSided, t, kept, none(SettleMode.OneSided));
  const fee = potFee(v, l, input.feeBps, input.feeCapBps, nobody);
  const viable = input.creatorIsTeam ? 0n : bpsFloorWide(u128(v + l), input.creatorShareBps);
  if (!nobody && l <= u128(fee + viable)) return settled(PotSettleMode.OneSided, t, kept, none(SettleMode.OneSided));
  const share = shareOf(input, v, l, fee);
  const brotKeeps = toU64(toU64(fee - share.fromFee) + input.openingFee);
  const prize = toU64(input.prize + input.sponsorPrize);
  const pool = nobody ? toU64(toU64(l - fee) - share.fromPot) : distributable(v, l, prize, fee, share.fromPot);
  // NobodyRight's Turbo is today's empty-winner rule: a Split with T_W = 0 (section 7.4).
  const turbo = turboSnapshot(SettleMode.Split, nobody ? 0n : t.turboRight, t.turboWrong, input.turboFeeBps);
  return {
    ...t,
    mode: nobody ? PotSettleMode.NobodyRight : PotSettleMode.Split,
    fee,
    share: toU64(share.fromPot + share.fromFee),
    shareFromFee: share.fromFee,
    fromPot: share.fromPot,
    distributable: pool,
    brotKeeps,
    toOpener: nobody ? input.prize : 0n,
    turbo,
  };
}
