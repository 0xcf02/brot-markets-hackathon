/**
 * Purpose: what a pot's route adds for the typed guess, F7 (QUESTION-FORMATS-SPEC 1.0.5 sections 6.7 and 9; Sprint 52, lane qs; the shape is
 *          api/pot-shapes-guess.ts's `PotGuessView`), pure, from the folded opening (pot-fold.ts) and the verified ask (pot-content.ts): the
 *          grid, the Cake's measured value and the radius claimed when it resolved (`CakeResolved`), the radius each counting pass tried
 *          (`PotTallied.pass` and `.radius`; pass 0 is no pass: a refunded pot's rent tallies carry it), the pass count, the guesses as
 *          VALUES ONLY (ascending decimal strings, at most `GUESS_VALUES_MAX`, `guess_count` beside: no wallet, amount, time or distance
 *          leaves this file) and, only once `pot_finalize` took a DECIDED snapshot with a guess, the confirmed radius (the last pass's: the
 *          program finalizes a guess pot only on a confirmed radius, and a backstop `Refund` has none) and the winners (inside it). Nothing
 *          here decides: the radius is the program's, read from its own events; the money is the pot's `result`. Everything is `null`
 *          before `CakeResolved` and on a void; a pot nobody guessed in is `"empty"`, never "confirmed" with no radius.
 *          Sprint 53 (the pair pass, coordinator H1): when the pass's SECOND radius confirms, `PotTallied.radius` still names the claim that failed:
 *          the confirmed radius is guess-confirmed.ts's (the last tally by `seq`, its pass whole), and the winners are the guesses inside it; the pass that
 *          confirmed it lists it beside the claim.
 * Version: 0.4.0 (Sprint 53's fix round: the last tally by `seq`, the whole pass, the confirmed radius beside the claim; 0.3.0, the confirmed radius of a pair pass; 0.2.0, the fix round: values only, `empty`, `final` after a void, no pass 0)
 * Sprint:  52 (lane qs); 53
 */
import { CakeState, PotSettleMode, VoidReason, type PotAsk } from "@brot/sdk/read";

import { GUESS_VALUES_MAX, type GuessState, type PotGuessView } from "./api/pot-shapes-guess";
import { confirmedOf } from "./guess-confirmed";
import type { Facts } from "./pot-fold";
import { lastOf, recordsOf, text, valuesOf } from "./pot-view-kit";

const abs = (n: bigint) => (n < 0n ? -n : n);
const ascending = (a: bigint, b: bigint) => (a < b ? -1 : a > b ? 1 : 0);

/**
 * The pass list: each pass that ran once, in order, with the radius it tried (pass 0 is no pass); the pass that CONFIRMED the radius names it
 * beside the claim (`confirmed_radius`: the event's `radius` is the claim that was tried first, the failed one when the program's second radius
 * confirmed, D24).
 */
function passesOf(f: Facts, confirmed: bigint | null): PotGuessView["passes"] {
  const seen = new Map<number, string>();
  for (const t of f.guessTallies) if (t.pass >= 1) seen.set(t.pass, text(t.radius)); // every tally of a pass carries its one radius
  const last = Math.max(0, ...seen.keys());
  return [...seen]
    .sort(([a], [b]) => a - b)
    .map(([pass, radius]) => ({ pass, radius, ...(pass === last && confirmed !== null ? { confirmed_radius: text(confirmed) } : {}) }));
}

/** One guess a wallet, from its first join (the program keeps one guess per wallet): the values, ascending, capped. */
function valuesOfGuesses(f: Facts, measured: bigint | null): { all: bigint[]; served: string[] } {
  const own = new Map<string, bigint>();
  for (const j of f.guessJoins) if (!own.has(j.baker)) own.set(j.baker, j.guess);
  const all = [...own.values()];
  const pick =
    measured === null
      ? [...all].sort(ascending).slice(0, GUESS_VALUES_MAX)
      : [...all]
          .sort((a, b) => ascending(abs(a - measured), abs(b - measured)) || ascending(a, b))
          .slice(0, GUESS_VALUES_MAX)
          .sort(ascending);
  return { all, served: pick.map(text) };
}

export function guessView(f: Facts, ask: PotAsk): PotGuessView {
  const [min, max, step] = valuesOf(ask);
  const points = step! > 0n && max! > min! ? (max! - min!) / step! + 1n : 0n;
  const resolved = f.resolved?.data ?? null;
  const voided = f.voided !== VoidReason.None;
  const decided = resolved !== null && resolved.state === CakeState.Resolved;
  const final = decided && !voided; // a contest that voids the pot after `CakeResolved` takes the result back
  const measured = final ? resolved.measured : null;
  const mode = f.finalized?.settleMode;
  const { all, served } = valuesOfGuesses(f, measured);
  // Finalized as a decided pot: the program takes the snapshot only on a confirmed radius, the last pass's, and only when that pass is whole.
  const confirmed =
    final && f.finalized !== null && mode !== PotSettleMode.Refund && all.length > 0
      ? confirmedOf(f.guessTallies, all.length)
      : null;
  const passes = passesOf(f, confirmed);
  const state: GuessState =
    resolved === null
      ? "open"
      : !final
        ? "refunded"
        : f.finalized === null
          ? "counting"
          : all.length === 0
            ? "empty" // nothing to count: the program finalizes such a pot as a refund of nothing, which is no refund to tell
            : mode === PotSettleMode.Refund
              ? "refunded"
              : "confirmed";
  return {
    ...{ kind: "guess", grid: { min: text(min!), max: text(max!), step: text(step!), points: text(points) } },
    exponent: lastOf(recordsOf(f), [1], 0)?.d.exponents[0] ?? null,
    ...{ final, measured: measured === null ? null : text(measured) },
    claimed_radius: final ? text(resolved.radius) : null,
    ...{ passes, pass_count: passes.length, state },
    confirmed_radius: confirmed === null ? null : text(confirmed),
    winners: confirmed === null || measured === null ? null : all.filter((g) => abs(g - measured) <= confirmed).length,
    guess_count: all.length,
    guesses: served,
  };
}
