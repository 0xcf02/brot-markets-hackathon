/**
 * Purpose: `potSnapshot`, what `pot_finalize` will store from a pot's sums and its verdict (QUESTION-FORMATS-SPEC 1.0.4
 *          sections 7.2 to 7.5): the mode, V, L and V_w, Brot's fee (capped when someone is right, uncapped when
 *          nobody is), the creator share, the distributable, what Brot keeps and what goes back to the opener, on
 *          today's parts (`creatorShare`, `distributable`, the void and no-entry returns). Mirrors
 *          programs/brot-markets/src/math/pot_snapshot.rs; pinned by tests/sdk/rust-bodies-pinned-48.ts.
 * Version: 0.2.1 (lane qp's fix round: the winners' weighted Turbo checked with V_w; 0.2.0, Sprint 48's second pass:
 *          aligned to lane qp's Rust; 0.1.0, the first pass, from the specification)
 * Sprint:  48 (lane qw: the pot's math in the SDK)
 *
 * | Case (early money, unweighted) | Mode |
 * |---|---|
 * | a void | `Refund`: every entry whole; the opening fee by the void's class |
 * | no entry at all, late ones included | `Refund`: the prize back; Brot keeps the opening fee |
 * | at most one answer holds money (not a guess), or a guess with nobody within the radius | `OneSided` |
 * | V = 0, two or more answers hold money (not a guess) | `NobodyRight`: the uncapped fee, the share, the rest back |
 * | V > 0, L = 0, or L ≤ fee + share (the capped fee) | `OneSided` |
 * | otherwise | `Split`: distributable = V + L − fee − share from the pot + the prize + the sponsors' pot parts |
 *
 * The share is computed on every pot, a house pot's too (the settlement pays it to Brot by the pot's flags, lane qp's
 * [PROP]). Early winning money or Turbo with no weight, or a weight with none, is `InvariantViolated` (I25): a decided
 * snapshot refuses books `pot_tally` has not read; a void reads no weight (the backstop passes `refundSums`).
 */
import { PotSettleMode } from "../../idl/generated/types";
import { refuse } from "../errors";
import { argU16, argU64 } from "./integers";
import { creatorShare, distributable, type CreatorShare } from "./payout";
import { nobodyRightShare, potFee, potViable } from "./pot-fee";
import { potAdd, potSub, type PotSums } from "./pot-sums";
import { checkedBps } from "./rounding";
import { keptOpeningReturn, voidReturn, type OpenerReturn, type VoidClass } from "./void";

/** The verdict the snapshot is taken on: the Cake's winners are already in the sums (`PotVerdict`). */
export type PotVerdict = { kind: "Decided" } | { kind: "Void"; voidClass: VoidClass };

/** Everything the snapshot needs (`PotInput`): amounts in lamports or USDC units, rates in bps as copied at opening. */
export type PotInput = {
  verdict: PotVerdict;
  sums: PotSums;
  /** A guess pot (section 6.7). */
  guess: boolean;
  prize: bigint;
  openingFee: bigint;
  /** The sponsors' pot parts: inside the distributable on a `Split`, back to their payers otherwise. */
  sponsorPrize: bigint;
  feeBps: number;
  feeCapBps: number;
  oneSidedFeeBps: number;
  creatorShareBps: number;
};

/** What `pot_finalize` stores (`PotSnap`); V, L and V_w are reported in every mode but a `Refund`. */
export type PotSnap = {
  mode: PotSettleMode;
  right: bigint;
  wrong: bigint;
  weightedRight: bigint;
  refundedLate: bigint;
  fee: bigint;
  /** `fromPot + shareFromFee`. */
  share: bigint;
  shareFromFee: bigint;
  fromPot: bigint;
  distributable: bigint;
  brotKeeps: bigint;
  toOpener: bigint;
};

/** `returned`: a mode with nothing split, its opener's return, the late parts refunded. */
const returned = (mode: PotSettleMode, s: PotSums, ret: OpenerReturn): PotSnap => ({
  mode,
  right: 0n,
  wrong: 0n,
  weightedRight: 0n,
  refundedLate: s.late,
  fee: 0n,
  share: 0n,
  shareFromFee: 0n,
  fromPot: 0n,
  distributable: 0n,
  brotKeeps: ret.brotKeeps,
  toOpener: ret.toOpener,
});

/** `finish`: the fee, the share and the pool written in, what Brot keeps from them, what goes back to the opener. */
function finish(
  mode: PotSettleMode,
  books: PotSnap,
  [fee, share, pool]: [bigint, CreatorShare, bigint],
  openingFee: bigint,
  toOpener: bigint,
): PotSnap {
  return {
    ...books,
    mode,
    fee,
    share: potAdd(share.fromPot, share.fromFee),
    shareFromFee: share.fromFee,
    fromPot: share.fromPot,
    distributable: pool,
    brotKeeps: potAdd(potSub(fee, share.fromFee), openingFee),
    toOpener,
  };
}

/** `nobody_right`: the uncapped fee, the share, the rest of the early money back; the prize back to its payer. */
function nobodyRight(i: PotInput, books: PotSnap): PotSnap {
  const entries = books.wrong;
  const fee = potFee(0n, entries, i.feeBps, i.feeCapBps, true);
  const share = nobodyRightShare(entries, fee, i.creatorShareBps);
  const back = potSub(potSub(entries, fee), share.fromPot);
  return finish(PotSettleMode.NobodyRight, books, [fee, share, back], i.openingFee, i.prize);
}

/** The snapshot (`pot_snapshot`). `MathOverflow` for a rate above 100% or an amount that does not fit. */
export function potSnapshot(input: PotInput): PotSnap {
  const i = input;
  [i.prize, i.openingFee, i.sponsorPrize].forEach((x) => argU64(x, "amount"));
  for (const rate of [i.feeBps, i.feeCapBps, i.oneSidedFeeBps, i.creatorShareBps]) checkedBps(argU16(rate, "bps"));
  const s = i.sums;
  // Summed before the void, as today's snapshot sums its sides first.
  const early = potAdd(s.right, s.wrong);
  if (i.verdict.kind === "Void") {
    return returned(PotSettleMode.Refund, s, voidReturn(i.verdict.voidClass, i.prize, i.openingFee));
  }
  const kept = keptOpeningReturn(i.prize, i.openingFee);
  if (early === 0n && s.late === 0n) return returned(PotSettleMode.Refund, s, kept);
  const unweighted = (s.right === 0n) !== (s.weightedRight === 0n);
  if (unweighted || (s.turboRight === 0n) !== (s.weightedTurboRight === 0n)) refuse("InvariantViolated");
  const books: PotSnap = {
    ...returned(PotSettleMode.OneSided, s, kept),
    right: s.right,
    wrong: s.wrong,
    weightedRight: s.weightedRight,
  };
  const lone = !i.guess && s.holders <= 1;
  if (lone || (i.guess && s.right === 0n)) return books;
  if (s.right === 0n) return nobodyRight(i, books);
  const fee = potFee(s.right, s.wrong, i.feeBps, i.feeCapBps, false);
  if (s.wrong === 0n || !potViable(s.right, s.wrong, fee, i.creatorShareBps)) return books;
  const share = creatorShare(s.right, s.wrong, i.prize, fee, i.creatorShareBps);
  const prizes = potAdd(i.prize, i.sponsorPrize);
  const pool = distributable(s.right, s.wrong, prizes, fee, share.fromPot);
  return finish(PotSettleMode.Split, books, [fee, share, pool], i.openingFee, 0n);
}
