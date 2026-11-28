/**
 * Purpose: the RIGHT radius of a guess pot, which a keeper (or anyone) claims in `cake_resolve` and in every `pot_guess_recount`, from public data
 *          only (QUESTION-FORMATS-SPEC 1.0.6 section 6.7; Sprint 53, rule CN, orchestrator decision D2): **the ONE function a caller uses**.
 *          Who counts (`guessCounting`): a wallet counts when its total stake (`PotEntry.amount`) reached the pot's minimum
 *          (`Pot.guessCountMin`, `guessCountMinOf` at the opening), and when fewer than `GUESS_COUNT_FLOOR` wallets reached it every wallet counts
 *          (`cake_resolve` sets the pot's ALL_COUNT flag). The right radius is the least distance `|guess - measured|` at which the counting
 *          wallets within it reach a tenth of the counting wallets, a whole distance at a time (everyone at the boundary is included); it is the
 *          radius `radiusVerdict` confirms, asked of `radiusVerdict` itself, so a change of the band's rule changes only that function. `0n` for a pot
 *          with no entry (every radius confirms it). Also an entry's early weighted stake from its joins (`guessEntryWeighted`, `weighted_amount`),
 *          which the winners' split still uses.
 * Version: 0.1.1 (provisional marker; 0.1.0 split from ./pot-guess.ts; rule CN counts wallets, not weighted stake)
 * Sprint:  53 (lane qw)
 *
 * PROVISIONAL (decisions D11 and D20, 2026-11-28): rule CN, which this mirror equals (it must equal the program's binary in this train), failed its red
 *          team and goes back to simulation; the band's rule is not chosen. The signature changes with it (a time-aware rule needs the joins' times,
 *          which `GuessStake` no longer carries), so build nothing more on `countMin`, `guessCounting`, `guessCountMinOf`, `countWithin` or `GuessJoin.counts`.
 */
import { refuse } from "../errors";
import { QUESTION_CONSTANTS } from "../questions-constants";
import { emptyGuessSums, guessDistance, radiusVerdict } from "./pot-guess";
import { curveWeight, weightedAmount } from "./pot-weight";
import { potAdd } from "./pot-sums";

/** One entry of a guess pot as the public data gives it: its guess and its total stake (`PotEntry.amount`, in the pot's own unit). */
export type GuessStake = { guess: bigint; amount: bigint };

/** The minimum stake that makes a wallet count, from the pot's minimum entry (`opening_write.rs`: `GUESS_COUNT_MIN_MULTIPLE` times it). */
export const guessCountMinOf = (minEntry: bigint): bigint =>
  BigInt(QUESTION_CONSTANTS.GUESS_COUNT_MIN_MULTIPLE) * minEntry;

/** Whether each entry counts: its stake reached `countMin`, or fewer than `GUESS_COUNT_FLOOR` wallets did (then every wallet counts). */
export function guessCounting(entries: readonly GuessStake[], countMin: bigint): boolean[] {
  const reached = entries.filter((e) => e.amount >= countMin).length;
  const all = reached < QUESTION_CONSTANTS.GUESS_COUNT_FLOOR;
  return entries.map((e) => all || e.amount >= countMin);
}

/** The right radius to claim (module documentation): a distance of the entries, or `0n` for a pot with none. */
export function rightGuessRadius(entries: readonly GuessStake[], measured: bigint, countMin: bigint): bigint {
  const counts = guessCounting(entries, countMin);
  const total = counts.filter(Boolean).length;
  if (total === 0) return 0n;
  const rows = entries.map((e, i) => ({ d: guessDistance(e.guess, measured), c: counts[i]! ? 1 : 0 }));
  rows.sort((a, b) => (a.d < b.d ? -1 : a.d > b.d ? 1 : 0));
  let inside = 0;
  for (let i = 0; i < rows.length;) {
    let j = i;
    let within = inside;
    while (j < rows.length && rows[j]!.d === rows[i]!.d) within += rows[j++]!.c;
    const sums = { ...emptyGuessSums(), countWithin: within, countInside: inside };
    if (radiusVerdict(sums, total) === "Confirmed") return rows[i]!.d;
    inside = within;
    i = j;
  }
  return refuse("MathOverflow");
}

/**
 * An entry's early weighted stake from its joins (`PotJoined.amount` and `.joined_at`): each join's amount times its curve weight at
 * its time, floored and at least 1 (`weighted_amount`), a late join (at or after `infoAt` when it is not zero; always zero for a
 * guess, which records no event) left out. `opensAt` and `entriesCloseAt` are the pot's.
 */
export function guessEntryWeighted(
  joins: readonly { amount: bigint; joinedAt: bigint }[],
  opensAt: bigint,
  entriesCloseAt: bigint,
  infoAt = 0n,
): bigint {
  return joins.reduce((sum, j) => {
    if (infoAt !== 0n && j.joinedAt >= infoAt) return sum;
    return potAdd(sum, weightedAmount(j.amount, curveWeight(opensAt, entriesCloseAt, j.joinedAt)));
  }, 0n);
}
