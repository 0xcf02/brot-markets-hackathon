/**
 * Purpose: the snapshot's parts, each held apart (QUESTION-FORMATS-SPEC 1.0.5 section 7.2, I25; lane qp's fix round, the
 *          differential audit's M1), as `check_pot_snapshot` runs them after its sums close: the late part is the books', the
 *          share's two parts add to it, what Brot keeps is what `pot_collect_fee` will move, the distributable closes against
 *          V, L, the prize and the sponsors' pot parts, the fee is no more than its rate's ceiling, the main pot and the Turbo
 *          each close on their own, and a `OneSided` or a `Refund` carries no fee, share or distributable; `checkWinners`
 *          re-sums V and the weighted V from the winners' books apart from `answerSums`. A field that disagrees with the books
 *          is `SnapshotInconsistent`. Mirrors programs/brot-markets/src/math/pot_parts.rs; pinned by
 *          tests/sdk/rust-bodies-pinned-50.ts.
 * Version: 0.1.0
 * Sprint:  50 (lane qw, after lane qp's fix round)
 */
import { PotSettleMode } from "../../idl/generated/types";
import { refuse } from "../errors";
import { toU64 } from "./integers";
import type { PotSnap } from "./pot-snapshot";
import type { AnswerBook } from "./pot-sums";
import type { TurboSnapshot } from "./turbo";

/** What the pot's books hold, summed over its answers (`Held`). */
export type Held = {
  pool: bigint;
  turbo: bigint;
  late: bigint;
  lateTurbo: bigint;
  prize: bigint;
  openingFee: bigint;
  sponsorPot: bigint;
  sponsorBrot: bigint;
};

const BPS = 10_000n;
const inconsistent = (holds: boolean) => (holds ? undefined : refuse("SnapshotInconsistent"));

/** The snapshot's parts in its mode (`check_pot_parts`). */
export function checkPotParts(held: Held, snap: PotSnap, turbo: TurboSnapshot, feeBps: number): void {
  const share = snap.fromPot + snap.shareFromFee === snap.share;
  inconsistent(share && snap.shareFromFee <= snap.fee && snap.refundedLate === held.late);
  const split = snap.mode === PotSettleMode.Split || snap.mode === PotSettleMode.NobodyRight;
  turboParts(held, turbo, split);
  if (split) {
    keepsAndDistributable(held, snap);
    pool(held, snap);
    feeCeiling(snap, feeBps);
  } else if (snap.mode === PotSettleMode.OneSided) {
    pool(held, snap);
    noSplit(held, snap, turbo);
  } else {
    noSplit(held, snap, turbo);
  }
}

/** What Brot keeps is the fee not given to the share and the opening fee; and `distributable + fee + from_pot = V + L` (plus the prizes in a `Split`). */
function keepsAndDistributable(held: Held, snap: PotSnap): void {
  const keeps = snap.fee - snap.shareFromFee + held.openingFee;
  const prizes = snap.mode === PotSettleMode.Split ? held.prize + held.sponsorPot : 0n;
  const out = snap.distributable + snap.fee + snap.fromPot;
  inconsistent(snap.fee >= snap.shareFromFee && keeps === snap.brotKeeps && out === snap.right + snap.wrong + prizes);
}

function pool(held: Held, snap: PotSnap): void {
  inconsistent(snap.right + snap.wrong + held.late === held.pool);
}

/** The fee is no more than its rate's ceiling, `fee × 10,000 < L × rate + 10,000`. */
function feeCeiling(snap: PotSnap, feeBps: number): void {
  inconsistent(snap.fee * BPS < snap.wrong * BigInt(feeBps) + BPS);
}

/** The Turbo closes on its own, in every mode; a `Split`'s Turbo shares its fee and its distributable out of its two sides. */
function turboParts(held: Held, turbo: TurboSnapshot, split: boolean): void {
  const sides = turbo.winning + turbo.losing + held.lateTurbo === held.turbo;
  inconsistent(sides && (!split || turbo.distributable + turbo.fee === turbo.winning + turbo.losing));
}

/** A `OneSided` or a `Refund` shares nothing out; a `OneSided` returns the prize and Brot keeps the opening fee. */
function noSplit(held: Held, snap: PotSnap, turbo: TurboSnapshot): void {
  const reported = snap.mode === PotSettleMode.Refund ? snap.right + snap.wrong : 0n;
  const none =
    snap.fee +
      snap.share +
      snap.shareFromFee +
      snap.fromPot +
      snap.distributable +
      turbo.fee +
      turbo.distributable +
      reported ===
    0n;
  const oneSided =
    snap.mode !== PotSettleMode.OneSided || (snap.toOpener === held.prize && snap.brotKeeps === held.openingFee);
  inconsistent(none && oneSided);
}

/** V and the weighted V are the winners' books, summed apart from `answerSums`; a void has no winner and both are zero (`check_winners`). */
export function checkWinners(books: readonly AnswerBook[], winners: number, snap: PotSnap): void {
  let right = 0n;
  let weighted = 0n;
  books.forEach((book, i) => {
    if (((winners >>> i) & 1) === 0) return;
    right = toU64(right + toU64(book.pool - book.late));
    weighted = toU64(weighted + book.weighted);
  });
  inconsistent(right === snap.right && weighted === snap.weightedRight);
}
