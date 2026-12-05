/**
 * Purpose: what a typed guess pot's snapshot WILL be, from its confirmed radius's books before `pot_finalize` runs
 *          (QUESTION-FORMATS-SPEC 1.0.6 sections 6.7 and 7.2; Sprint 54, the Sprint 53 delta red team's L1): `guess_pot_sums`
 *          then `pot_snapshot` on the confirming pass's sums and the books' one column, exactly as `take_decided` composes them
 *          (programs/brot-markets/src/instructions/pots/guess_settle.rs), and only the mode is returned. A page that says who
 *          shares the pot before the snapshot asks this, not whether nothing lay outside the radius: a little money outside
 *          settles one-sided too (the money outside is at most the fee and the creator's share).
 * Version: 0.1.0
 * Sprint:  54 (lane qw)
 */
import type { Pot } from "../accounts-questions";
import { PotSettleMode } from "../../idl/generated/types";
import { isRefusal } from "../errors";
import { emptyGuessSums, guessPotSums } from "./pot-guess";
import { potSnapshot } from "./pot-snapshot";
import { prizesPot } from "./pot-take";

type Input = Pick<
  Pot,
  | "books"
  | "guess"
  | "prizeLamports"
  | "openingFee"
  | "sponsors"
  | "creatorPrizeLamports"
  | "feeBps"
  | "feeCapBps"
  | "oneSidedFeeBps"
  | "creatorShareBps"
>;

/**
 * The mode the snapshot of a decided guess pot takes on its books as they stand now, or `null` when the books do not let it be
 * said (a column that does not nest, an amount past a u64: the mirror's own refusal, never a guess). The caller makes sure the
 * radius is confirmed: this reads the pass the pot holds.
 */
export function guessSnapshotMode(pot: Input): PotSettleMode | null {
  const book = (column: readonly bigint[]) => column[0] ?? 0n;
  const pool = book(pot.books.pool);
  const late = book(pot.books.late);
  const turbo = book(pot.books.turbo);
  const lateTurbo = book(pot.books.lateTurbo);
  if (late > pool || lateTurbo > turbo) return null;
  const g = pot.guess;
  try {
    const sums = guessPotSums(
      {
        ...emptyGuessSums(),
        stakeWithin: g.stakeWithin,
        turboWithin: g.turboWithin,
        weightedWithin: g.weightedWithin,
        weightedTurboWithin: g.weightedTurboWithin,
      },
      pool - late,
      turbo - lateTurbo,
      late,
      lateTurbo,
    );
    return potSnapshot({
      verdict: { kind: "Decided" },
      sums,
      guess: true,
      prize: pot.prizeLamports,
      openingFee: pot.openingFee,
      sponsorPrize: prizesPot(pot),
      feeBps: pot.feeBps,
      feeCapBps: pot.feeCapBps,
      oneSidedFeeBps: pot.oneSidedFeeBps,
      creatorShareBps: pot.creatorShareBps,
    }).mode;
  } catch (error) {
    if (isRefusal(error) || error instanceof RangeError) return null;
    throw error;
  }
}
